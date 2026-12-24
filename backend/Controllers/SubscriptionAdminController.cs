using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;
using VendorCheck.Api.Services;

namespace VendorCheck.Api.Controllers;

[ApiController, Authorize(Policy = "Console"), RequestSizeLimit(4096)]
[Route("api/v1/admin/subscriptions")]
public sealed class SubscriptionAdminController(VendorCheckDbContext db, SePaySettings settings) : ControllerBase
{
    private Account Actor => AuthController.Current(User);
    public record PriceInput([Required] string Plan, int Months, [property: JsonRequired] long? Amount, int Revision);
    public record ReviewInput([Required, MaxLength(300)] string Note);

    [HttpGet]
    public async Task<IActionResult> Get()
    {
        await using var tx = await db.BeginAdmin(Actor);
        var prices = await db.PlanPrices.OrderBy(p => p.Plan).ThenBy(p => p.Months).ToListAsync();
        var orders = await db.SubscriptionOrders.OrderByDescending(o => o.CreatedAt).Take(50).ToListAsync();
        var receipts = await db.SubscriptionReceipts.OrderByDescending(r => r.Outcome != "Applied" && r.ReviewedAt == null)
            .ThenByDescending(r => r.ReceivedAt).Take(50)
            .Select(r => new { id = r.TransactionId.ToString(), r.ApiId, r.Code, r.TenantId, r.Amount, r.TransferredAt,
                r.Outcome, r.ReviewedAt, r.Note }).ToListAsync();
        var now = DateTimeOffset.UtcNow;
        return Ok(new
        {
            prices, receipts,
            orders = orders.Select(o => new { o.TenantId, order = SubscriptionBilling.View(o, now) }),
            configuration = new { settings.Enabled, settings.BankReady, settings.Signed, settings.Ready, settings.ApiReady }
        });
    }

    [HttpPost("prices")]
    public async Task<IActionResult> SetPrice(PriceInput input)
    {
        if (input.Plan is not ("Basic" or "Pro") || input.Months is not (1 or 3 or 6 or 12) ||
            input.Amount is < 1 or > 999999999999 || input.Revision < 0) return BadRequest();
        var actor = Actor;
        await using var tx = await db.BeginAdmin(actor);
        var price = await SubscriptionBilling.LockPrice(db, input.Plan, input.Months);
        if (price.Revision != input.Revision) return Conflict();
        if (price.Amount == input.Amount) return Ok(price);
        var old = price.Amount;
        price.Amount = input.Amount;
        price.Revision++;
        db.AdminEvents.Add(new AdminEvent
        {
            ActorId = actor.UserId, TenantId = actor.TenantId, TargetId = actor.TenantId,
            Action = $"Đổi giá {price.Plan} {price.Months} tháng",
            Reason = $"{old?.ToString() ?? "Tắt"} → {price.Amount?.ToString() ?? "Tắt"} (VND)"
        });
        return await Save(price);
    }

    [HttpPost("receipts/{id:long}/review")]
    public async Task<IActionResult> Review(long id, ReviewInput input)
    {
        if (input.Note.Trim().Length < 5 || input.Note.Any(char.IsControl)) return BadRequest();
        var actor = Actor;
        await using var tx = await db.BeginAdmin(actor);
        var receipt = await db.SubscriptionReceipts.SingleOrDefaultAsync(r => r.TransactionId == id);
        if (receipt == null) return NotFound();
        if (receipt.Outcome == "Applied" || receipt.ReviewedAt.HasValue) return Conflict();
        await db.SetTenant(receipt.TenantId);
        if (await SubscriptionBilling.LockCompany(db, receipt.TenantId) == null) return NotFound();
        var order = await db.SubscriptionOrders.SingleAsync(o => o.Code == receipt.Code);
        if (order.Status == "Review" && !await db.SubscriptionReceipts.AnyAsync(r =>
                r.Code == receipt.Code && r.TransactionId != id && r.Outcome != "Applied" && r.ReviewedAt == null))
            order.Status = "Cancelled";
        receipt.ReviewedAt = DateTimeOffset.UtcNow;
        receipt.ReviewedBy = actor.UserId;
        receipt.Note = input.Note.Trim();
        db.AdminEvents.Add(new AdminEvent
        {
            ActorId = actor.UserId, TenantId = receipt.TenantId, TargetId = receipt.TenantId,
            Action = $"Đối chiếu SePay {id}", Reason = receipt.Note
        });
        return await Save(new { receipt.Code });
    }

    private async Task<IActionResult> Save(object result)
    {
        try
        {
            await db.SaveChangesAsync();
            await db.Database.CommitTransactionAsync();
            return Ok(result);
        }
        catch (DbUpdateConcurrencyException) { return Conflict(); }
    }
}
