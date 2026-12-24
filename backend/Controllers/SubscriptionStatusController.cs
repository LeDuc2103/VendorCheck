using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Services;

namespace VendorCheck.Api.Controllers;

[ApiController, Authorize(Roles = "Owner"), AllowRenewal, RequestSizeLimit(1024)]
[Route("api/v1/subscriptions")]
public sealed class SubscriptionStatusController(VendorCheckDbContext db, SePaySettings settings,
    SubscriptionWatch watch, SePayClient client, SubscriptionPayments payments) : ControllerBase
{
    public record Input([Required, RegularExpression("^VCK[A-F0-9]{16}$")] string Code);

    private IActionResult WaitUntil(string result, DateTimeOffset next) => Ok(new
    {
        result, retryAfterMs = Math.Max(0, (int)Math.Ceiling((next - DateTimeOffset.UtcNow).TotalMilliseconds))
    });

    [HttpPost("watch")]
    public async Task<IActionResult> Watch(Input input, CancellationToken token)
    {
        var actor = AuthController.Current(User);
        if (!SubscriptionBilling.IsBuyer(actor)) return Forbid();
        var result = await watch.Wait(actor.TenantId, input.Code, actor.TenantRevision, token);
        return result switch
        {
            "missing" => NotFound(),
            "busy" => StatusCode(429),
            _ => Ok(new { changed = result == "changed" })
        };
    }

    [HttpPost("check")]
    public async Task<IActionResult> Check(Input input, CancellationToken token)
    {
        var actor = AuthController.Current(User);
        if (!SubscriptionBilling.IsBuyer(actor)) return Forbid();
        if (!settings.ApiReady) return Ok(new { result = "disabled" });

        SubscriptionOrder? order;
        DateTimeOffset next;
        await using (var tx = await db.Database.BeginTransactionAsync(token))
        {
            await db.SetTenant(actor.TenantId);
            var now = DateTimeOffset.UtcNow;
            var orders = db.SubscriptionOrders.Where(o => o.TenantId == actor.TenantId && o.Code == input.Code);
            order = await orders.AsNoTracking().SingleOrDefaultAsync(token);
            if (order == null) return NotFound();
            if (!settings.Matches(order) || order.TenantRevision != actor.TenantRevision ||
                SubscriptionBilling.State(order, now) != "Pending") return Ok(new { result = "refresh" });

            if (order.NextCheckAt is { } due && due > now) return WaitUntil("recent", due);

            // Claim one slot across tabs and instances. A repeat request must never
            // move the deadline forward. Time spent on the lookup counts toward the interval.
            var age = (now - order.CreatedAt).TotalSeconds;
            next = now.AddSeconds(age < 60 ? 3 : age < 180 ? 10 : 30);
            var claimed = await orders.Where(o => o.Status == "Pending" && o.ExpiresAt > now &&
                (o.NextCheckAt == null || o.NextCheckAt <= now))
                .ExecuteUpdateAsync(update => update.SetProperty(o => o.NextCheckAt, next), token);
            if (claimed == 0)
            {
                var actual = await orders.Where(o => o.Status == "Pending")
                    .Select(o => o.NextCheckAt).SingleOrDefaultAsync(token);
                return actual.HasValue ? WaitUntil("recent", actual.Value) : Ok(new { result = "refresh" });
            }
            await tx.CommitAsync(token);
        }
        var lookup = await client.Find(order, token);
        if (lookup == null)
        {
            // Share a longer provider backoff with other instances without overwriting
            // a newer claim or holding a DB transaction while SePay is responding.
            var retryAt = client.RetryAt;
            if (retryAt > next)
            {
                await using var tx = await db.Database.BeginTransactionAsync(token);
                await db.SetTenant(actor.TenantId);
                await db.SubscriptionOrders.Where(o => o.TenantId == actor.TenantId && o.Code == input.Code &&
                    o.Status == "Pending" && o.NextCheckAt == next)
                    .ExecuteUpdateAsync(update => update.SetProperty(o => o.NextCheckAt, retryAt), token);
                await tx.CommitAsync(token);
                next = retryAt;
            }
            return WaitUntil("unavailable", next);
        }
        if (lookup.Payments.Count == 0) return WaitUntil("waiting", next);
        await payments.Record(order.Code, lookup.Payments, actor.TenantId, lookup.Ambiguous, token);
        return Ok(new { result = "refresh" });
    }
}
