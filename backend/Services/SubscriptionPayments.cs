using System.Globalization;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

public sealed record SePayPayment(long? WebhookId, Guid? ApiId, string? BankReference,
    long Amount, DateTimeOffset TransferredAt)
{
    public static string? Reference(string? value)
    {
        var text = value?.Trim().ToUpperInvariant();
        return text is { Length: > 0 and <= 160 } && !text.Any(char.IsControl) ? text : null;
    }
}

public sealed class SubscriptionPayments(VendorCheckDbContext db, SePaySettings settings, SubscriptionWatch watch)
{
    // Called only with validated incoming transfers. No network I/O to SePay inside this transaction.
    public async Task Record(string code, IReadOnlyList<SePayPayment> payments, Guid? expectedTenant,
        bool ambiguous, CancellationToken token)
    {
        if (payments.Count == 0) return;
        await using var tx = await db.Database.BeginTransactionAsync(token);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT set_config('vendorcheck.subscription_code',{code},true)", token);
        var tenantId = await db.SubscriptionOrders.Where(o => o.Code == code)
            .Select(o => (Guid?)o.TenantId).SingleOrDefaultAsync(token);
        if (tenantId == null || (expectedTenant.HasValue && tenantId != expectedTenant)) return;

        await db.SetTenant(tenantId.Value);
        // Both sources serialize on the same tenant, even on different Vercel instances.
        var tenant = await SubscriptionBilling.LockCompany(db, tenantId.Value);
        if (tenant == null) return;
        var order = await db.SubscriptionOrders.SingleAsync(o => o.TenantId == tenant.TenantId && o.Code == code, token);
        var now = DateTimeOffset.UtcNow;
        var state = SubscriptionBilling.State(order, now);
        var until = SubscriptionBilling.Extend(tenant.AccessUntil, order.Months, AccessScope.Today);
        foreach (var payment in payments.OrderBy(p => p.ApiId))
        {
            // A repeated webhook id is also unique across tenants and order codes.
            var id = payment.WebhookId ?? await db.Database.SqlQueryRaw<long>(
                """SELECT nextval('public.subscription_api_receipt_id') AS "Value" """).SingleAsync(token);
            var uuid = payment.ApiId?.ToString() ?? "";
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                SELECT set_config('vendorcheck.sepay_id',{id.ToString(CultureInfo.InvariantCulture)},true),
                       set_config('vendorcheck.sepay_uuid',{uuid},true)
                """, token);
            if (payment.WebhookId.HasValue)
                await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({id})", token);
            else
                await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(3814,hashtext({uuid}))", token);

            // SePay v2 returns UUIDs, the webhook returns numbers. Match the common bank
            // reference only across sources. Two different transfers must remain visible.
            var api = payment.ApiId.HasValue;
            if (await db.SubscriptionReceipts.AnyAsync(r => r.TransactionId == id ||
                (api && r.ApiId == payment.ApiId) ||
                (r.TenantId == tenant.TenantId && r.Code == code && r.ApiId.HasValue != api &&
                    payment.BankReference != null && r.BankReference == payment.BankReference &&
                    r.Amount == payment.Amount && r.TransferredAt == payment.TransferredAt), token)) continue;

            var outcome = state == "Paid" ? "Duplicate" : state != "Pending" ? state :
                ambiguous || payments.Count != 1 ? "Review" :
                !SubscriptionBilling.ValidTransferTime(order, payment.TransferredAt, now) ? "InvalidTime" :
                order.Amount != payment.Amount ? "AmountMismatch" :
                !settings.Matches(order) || tenant.Revision != order.TenantRevision ||
                !SubscriptionBilling.CanBuy(tenant, order.Plan) || until == null ? "Changed" : "Applied";

            db.SubscriptionReceipts.Add(new SubscriptionReceipt
            {
                TransactionId = id, ApiId = payment.ApiId, BankReference = payment.BankReference,
                TenantId = tenant.TenantId, Code = code, Amount = payment.Amount,
                ReceivedAt = now, TransferredAt = payment.TransferredAt, Outcome = outcome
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
            // The RLS insert policy checks the current individual transaction id.
            await db.SaveChangesAsync(token);
        }
        await tx.CommitAsync(token);
        watch.Notify(tenant.TenantId, code);
    }
}
