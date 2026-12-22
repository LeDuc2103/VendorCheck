using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Services;

namespace VendorCheck.Api.Controllers;

[ApiController, AllowAnonymous]
public sealed class SePayController(VendorCheckDbContext db, SePaySettings settings) : ControllerBase
{
    private sealed record Transfer(long Id, string? Gateway, string? AccountNumber, string? SubAccount,
        string? Code, string? TransferType, decimal TransferAmount, string? TransactionDate);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        AllowDuplicateProperties = false,
        PropertyNameCaseInsensitive = false,
        MaxDepth = 8
    };
    private IActionResult Acknowledge() => StatusCode(201, new { success = true });

    [HttpPost("api/webhooks/sepay"), SePayEndpoint, RequestSizeLimit(16384)]
    public async Task<IActionResult> Receive(CancellationToken token)
    {
        if (!settings.Ready) return StatusCode(503);
        if (!Request.HasJsonContentType() || Request.Headers.ContainsKey("Content-Encoding"))
            return StatusCode(415);
        using var buffer = new MemoryStream();
        await Request.Body.CopyToAsync(buffer, token);
        var body = buffer.ToArray();
        if (!settings.Verify(Request.Headers["X-SePay-Timestamp"].ToString(),
                Request.Headers["X-SePay-Signature"].ToString(), body)) return Unauthorized();

        Transfer? transfer;
        try { transfer = JsonSerializer.Deserialize<Transfer>(body, Json); }
        catch (JsonException) { return BadRequest(); }
        if (transfer == null || transfer.Id < 0) return BadRequest();
        // A signed dashboard test (id=0), unrelated transfers and outflows never grant access.
        if (transfer.Id == 0 || transfer.TransferType != "in" ||
            transfer.AccountNumber != settings.Number || !string.IsNullOrWhiteSpace(transfer.SubAccount) ||
            !string.Equals(transfer.Gateway, settings.Bank, StringComparison.OrdinalIgnoreCase)) return Acknowledge();
        var code = transfer.Code?.Trim().ToUpperInvariant() ?? "";
        if (!Regex.IsMatch(code, "^VCK[A-F0-9]{16}$")) return Acknowledge();
        if (transfer.TransferAmount <= 0 || transfer.TransferAmount > long.MaxValue ||
            transfer.TransferAmount != decimal.Truncate(transfer.TransferAmount) ||
            !DateTime.TryParseExact(transfer.TransactionDate, "yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out var local)) return BadRequest();
        var transferred = new DateTimeOffset(local, TimeSpan.FromHours(7)).ToUniversalTime();

        await using var tx = await db.Database.BeginTransactionAsync(token);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            SELECT set_config('vendorcheck.subscription_code',{code},true),
                   set_config('vendorcheck.sepay_id',{transfer.Id.ToString(CultureInfo.InvariantCulture)},true)
            """, token);
        var tenantId = await db.SubscriptionOrders.Where(o => o.Code == code)
            .Select(o => (Guid?)o.TenantId).SingleOrDefaultAsync(token);
        if (tenantId == null) return Acknowledge();

        // Serialise redeliveries even if a repeated transaction id refers to a different order.
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({transfer.Id})", token);
        if (await db.SubscriptionReceipts.AnyAsync(r => r.TransactionId == transfer.Id, token)) return Acknowledge();
        await db.SetTenant(tenantId.Value);
        var tenant = await SubscriptionBilling.LockCompany(db, tenantId.Value);
        if (tenant == null) return Acknowledge();
        var order = await db.SubscriptionOrders.SingleAsync(o => o.TenantId == tenant.TenantId && o.Code == code, token);
        var now = DateTimeOffset.UtcNow;
        var until = SubscriptionBilling.Extend(tenant.AccessUntil, order.Months, AccessScope.Today);
        var state = SubscriptionBilling.State(order, now);
        var outcome = state == "Paid" ? "Duplicate" : state != "Pending" ? state :
            transferred < order.CreatedAt.AddSeconds(-1) || transferred >= order.ExpiresAt || transferred > now.AddMinutes(5) ? "InvalidTime" :
            order.Amount != transfer.TransferAmount ? "AmountMismatch" :
            !settings.Matches(order) || tenant.Revision != order.TenantRevision ||
            !SubscriptionBilling.CanBuy(tenant, order.Plan) || until == null ? "Changed" : "Applied";

        db.SubscriptionReceipts.Add(new SubscriptionReceipt
        {
            TransactionId = transfer.Id, TenantId = tenant.TenantId, Code = code,
            Amount = (long)transfer.TransferAmount, ReceivedAt = now, TransferredAt = transferred, Outcome = outcome
        });
        if (outcome == "Applied")
        {
            order.Status = "Paid";
            order.AccessUntil = tenant.AccessUntil = until;
            order.PaidAt = now;
            tenant.Plan = order.Plan;
            tenant.Revision++;
        }
        else if (order.Status == "Pending") order.Status = "Review";
        await db.SaveChangesAsync(token);
        await tx.CommitAsync(token);
        return Acknowledge();
    }
}
