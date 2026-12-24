using System.ComponentModel.DataAnnotations;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;
using VendorCheck.Api.Services;
using static VendorCheck.Api.Services.SubscriptionBilling;

namespace VendorCheck.Api.Controllers;

[ApiController, Authorize(Roles = "Owner"), AllowRenewal, RequestSizeLimit(2048)]
[Route("api/v1/subscriptions")]
public sealed class SubscriptionsController(VendorCheckDbContext db, SePaySettings settings) : ControllerBase
{
    private Account Actor => AuthController.Current(User);
    public record Purchase([Required] string Plan, int Months, int Revision, long Amount, [Required] int? TenantRevision);

    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var actor = Actor;
        if (!IsBuyer(actor)) return Forbid();
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(actor.TenantId);
        var company = await db.Tenants.SingleAsync(t => t.TenantId == actor.TenantId);
        if (company.IsBlocked || company.Revision != actor.TenantRevision) return Unauthorized();
        var prices = await db.PlanPrices.AsNoTracking().OrderBy(p => p.Plan).ThenBy(p => p.Months).ToListAsync();
        var orders = await db.SubscriptionOrders.AsNoTracking().Where(o => o.TenantId == actor.TenantId)
            .OrderByDescending(o => o.CreatedAt).Take(20).ToListAsync();
        var now = DateTimeOffset.UtcNow;
        var today = AccessScope.Today;
        var pending = orders.FirstOrDefault(o => State(o, now) == "Pending" && o.TenantRevision == company.Revision);
        return Ok(new
        {
            now, today, tenantRevision = company.Revision, company.Plan, company.AccessUntil, configured = settings.Ready, reconcile = settings.ApiReady,
            prices = prices.Select(p => new
            {
                p.Plan, p.Months, p.Amount, p.Revision,
                until = CanBuy(company, p.Plan) ? Extend(company.AccessUntil, p.Months, today) : null
            }),
            orders = orders.Select(o => SubscriptionBilling.View(o, now)),
            checkout = pending != null && settings.Ready && settings.Matches(pending)
                ? new { pending.Code, pending.Bank, pending.AccountNumber, pending.NextCheckAt, settings.Bin, settings.Holder } : null
        });
    }

    [HttpPost("orders")]
    public async Task<IActionResult> Create(Purchase input)
    {
        var actor = Actor;
        if (!IsBuyer(actor)) return Forbid();
        if (!settings.Ready) return StatusCode(503);
        if (input.Plan is not ("Basic" or "Pro") || input.Months is not (1 or 3 or 6 or 12) ||
            input.Amount <= 0 || input.Revision < 0) return BadRequest();
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(actor.TenantId);
        var company = await LockCompany(db, actor.TenantId);
        if (company == null || company.IsBlocked || company.Revision != actor.TenantRevision) return Unauthorized();
        if (input.TenantRevision != company.Revision) return Conflict();
        if (await db.SubscriptionOrders.AnyAsync(o => o.TenantId == actor.TenantId && o.Status == "Review"))
            return Conflict(new { code = "order_review" });
        if (!CanBuy(company, input.Plan) || Extend(company.AccessUntil, input.Months, AccessScope.Today) == null)
            return Conflict(new { code = "plan_change" });
        var now = DateTimeOffset.UtcNow;
        var pending = await db.SubscriptionOrders.SingleOrDefaultAsync(o => o.TenantId == actor.TenantId && o.Status == "Pending");
        if (pending != null)
        {
            if (pending.ExpiresAt > now && pending.TenantRevision == company.Revision && settings.Matches(pending))
            {
                if (pending.Plan == input.Plan && pending.Months == input.Months && pending.Amount == input.Amount)
                    return Ok(SubscriptionBilling.View(pending, now));
                return Conflict(new { code = "order_pending" });
            }
            pending.Status = pending.ExpiresAt <= now ? "Expired" : "Cancelled";
            await db.SaveChangesAsync();
        }
        // A price update may race with checkout. Lock the quoted price until the snapshot is committed.
        var price = await LockPrice(db, input.Plan, input.Months);
        if (price.Amount == null || price.Amount != input.Amount || price.Revision != input.Revision)
            return Conflict(new { code = "price_changed" });

        var order = new SubscriptionOrder
        {
            Code = "VCK" + Convert.ToHexString(RandomNumberGenerator.GetBytes(8)),
            TenantId = company.TenantId, BuyerId = actor.UserId, TenantRevision = company.Revision,
            Plan = price.Plan, Months = price.Months, Amount = price.Amount.Value, Status = "Pending",
            Bank = settings.Bank, AccountNumber = settings.Number, CreatedAt = now, ExpiresAt = now.AddMinutes(30)
        };
        db.SubscriptionOrders.Add(order);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(SubscriptionBilling.View(order, now));
    }

    [HttpPost("orders/{code}/cancel")]
    public async Task<IActionResult> Cancel(string code)
    {
        var actor = Actor;
        if (!IsBuyer(actor)) return Forbid();
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(actor.TenantId);
        var company = await LockCompany(db, actor.TenantId);
        if (company == null || company.IsBlocked || company.Revision != actor.TenantRevision) return Unauthorized();
        var order = await db.SubscriptionOrders.SingleOrDefaultAsync(o => o.TenantId == actor.TenantId && o.Code == code);
        if (order == null) return NotFound();
        if (State(order, DateTimeOffset.UtcNow) != "Pending") return Conflict();
        order.Status = "Cancelled";
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { order.Code });
    }
}
