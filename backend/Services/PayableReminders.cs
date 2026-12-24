using System.Net.Mail;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;

namespace VendorCheck.Api.Services;

public sealed record DueSummary(int Overdue, int DueToday, int Upcoming)
{
    public int Count => Overdue + DueToday + Upcoming;

    public string Message(DateOnly today) => $"""
        VendorCheck · Nhắc hạn thanh toán ngày {today:dd/MM/yyyy} (giờ Việt Nam)

        Có {Count} kỳ công nợ còn số dư đã quá hạn hoặc đến hạn từ hôm nay đến {today.AddDays(7):dd/MM/yyyy}.
        • Đã quá hạn · {Overdue} kỳ
        • Đến hạn hôm nay · {DueToday} kỳ
        • Đến hạn trong 7 ngày tới · {Upcoming} kỳ

        Đăng nhập VendorCheck và mở mục Công nợ để kiểm tra số dư mới nhất trước khi thanh toán.
        Bạn nhận thư này vì đã bật nhắc hạn. Để ngừng nhận, vào Công nợ và chọn Tắt nhắc hạn.
        """;
}

public sealed record ReminderPreferences(bool Enabled, bool Configured, bool Local, DateOnly Today,
    DueSummary Summary, DateOnly? AttemptDay, string? Status, DateTimeOffset? SentAt);
public sealed record ReminderResult(int Sent, int Failed);

public sealed class PayableReminders(VendorCheckDbContext db, OtpConfiguration configuration,
    IServiceScopeFactory scopes, ILogger<PayableReminders> logger)
{
    private sealed record Recipient(Guid UserId, string Email);

    internal static string? CronSecret()
    {
        var secret = Environment.GetEnvironmentVariable("CRON_SECRET")?.Trim();
        return secret is { Length: >= 32 } ? secret : null;
    }

    private Gmail? Sender()
    {
        try { return configuration.Read().Email; }
        catch (Exception e) when (e is CryptographicException or IOException or UnauthorizedAccessException or JsonException)
        {
            logger.LogWarning("Không đọc được cấu hình email nhắc công nợ.");
            return null;
        }
    }

    private static async Task<DueSummary> Summary(VendorCheckDbContext context, Guid tenant, DateOnly today, CancellationToken ct)
    {
        var until = today.AddDays(7);
        var counts = await context.VendorPayables.AsNoTracking()
            .Where(p => p.TenantId == tenant && p.PaidAmount < p.TotalAmount && p.DueDate != null && p.DueDate <= until)
            .GroupBy(p => p.TenantId)
            .Select(g => new DueSummary(g.Count(p => p.DueDate < today), g.Count(p => p.DueDate == today),
                g.Count(p => p.DueDate > today))).SingleOrDefaultAsync(ct);
        return counts ?? new(0, 0, 0);
    }

    public async Task<ReminderPreferences?> Preferences(Account actor, bool? enabled, CancellationToken ct)
    {
        var today = AccessScope.Today;
        var configured = Sender() != null && OtpConfiguration.CanReceiveMail(actor.Email)
            && (!LocalDatabase.IsCloud || CronSecret() != null);
        if (enabled == true && !configured) return null;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.SetEmail(actor.Email);
        await db.SetTenant(actor.TenantId);
        var user = db.Users.Where(u => u.UserId == actor.UserId && u.TenantId == actor.TenantId
            && u.Email == actor.Email && u.Revision == actor.Revision && u.WorkRole == actor.WorkRole);
        if (enabled.HasValue)
            await user.ExecuteUpdateAsync(s => s.SetProperty(u => u.PayableReminders, enabled.Value), ct);
        var state = await user.Select(u => new { u.PayableReminders, u.ReminderAttemptDay, u.ReminderStatus, u.ReminderSentAt })
            .SingleOrDefaultAsync(ct);
        if (state == null) return null;
        var summary = await Summary(db, actor.TenantId, today, ct);
        await tx.CommitAsync(ct);
        return new(state.PayableReminders, configured, !LocalDatabase.IsCloud, today, summary,
            state.ReminderAttemptDay, state.ReminderStatus, state.ReminderSentAt);
    }

    public async Task<ReminderResult?> Dispatch(CancellationToken ct)
    {
        // Run the daily retention pass even when reminder email is not configured.
        try { await db.ClearExpiredTrials(ct); }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("Trial request cleanup failed ({Kind})", e.GetType().Name);
        }
        var sender = Sender();
        if (sender == null) return null;
        var today = AccessScope.Today;
        Guid[] tenants;
        await using (var tx = await db.Database.BeginTransactionAsync(ct))
        {
            await db.Database.ExecuteSqlRawAsync("SELECT set_config('vendorcheck.reminder_scan','on',true)", ct);
            tenants = await db.Database.SqlQueryRaw<Guid>("SELECT * FROM public.payable_reminder_tenants()").ToArrayAsync(ct);
        }
        int sent = 0, failed = 0;
        await Parallel.ForEachAsync(tenants, new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = ct },
            async (tenant, token) =>
            {
                await using var scope = scopes.CreateAsyncScope();
                var context = scope.ServiceProvider.GetRequiredService<VendorCheckDbContext>();
                Recipient[] recipients;
                await using (var tx = await context.Database.BeginTransactionAsync(token))
                {
                    await context.SetTenant(tenant);
                    await context.Database.ExecuteSqlRawAsync("SELECT set_config('vendorcheck.reminder_scan','on',true)", token);
                    recipients = await context.Database.SqlQueryRaw<Recipient>(
                        "SELECT * FROM public.payable_reminder_recipients()").ToArrayAsync(token);
                }
                foreach (var recipient in recipients)
                {
                    token.ThrowIfCancellationRequested();
                    if (today != AccessScope.Today || !OtpConfiguration.CanReceiveMail(recipient.Email)) continue;
                    var summary = await Reserve(context, tenant, recipient, today, token);
                    if (summary == null) continue;
                    var success = false;
                    try
                    {
                        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
                        timeout.CancelAfter(TimeSpan.FromSeconds(15));
                        await EmailDelivery.Send(sender, recipient.Email, $"VendorCheck · Nhắc hạn công nợ {today:dd/MM/yyyy}",
                            summary.Message(today), timeout.Token);
                        success = true;
                        Interlocked.Increment(ref sent);
                    }
                    catch (Exception e) when (e is SmtpException or IOException or OperationCanceledException
                        or System.Net.Sockets.SocketException or System.Security.Authentication.AuthenticationException)
                    {
                        // Do not log addresses, credentials or provider responses.
                        logger.LogWarning("Payable reminder delivery failed ({Type}).", e.GetType().Name);
                        Interlocked.Increment(ref failed);
                    }
                    await Record(context, tenant, recipient, today, success);
                }
            });
        return new(sent, failed);
    }

    // Claim the VN calendar day before contacting SMTP. A second scheduler or an uncertain
    // SMTP result must never cause a duplicate. Do not hold a database lock during delivery.
    private static async Task<DueSummary?> Reserve(VendorCheckDbContext context, Guid tenant, Recipient recipient,
        DateOnly today, CancellationToken ct)
    {
        await using var tx = await context.Database.BeginTransactionAsync(ct);
        await context.SetTenant(tenant);
        await context.SetEmail(recipient.Email);
        var summary = await Summary(context, tenant, today, ct);
        if (summary.Count == 0) return null;
        var affected = await context.Users.Where(u => u.UserId == recipient.UserId && u.TenantId == tenant
            && u.Email == recipient.Email && u.PayableReminders && !u.IsBlocked && !u.MustChangePassword
            && u.Role == "Owner" && (u.WorkRole == "Owner" || u.WorkRole == "Manager" || u.WorkRole == "Accountant")
            && (u.ReminderAttemptDay == null || u.ReminderAttemptDay < today)
            && context.Tenants.Any(t => t.TenantId == tenant && !t.IsBlocked && (t.AccessUntil == null || t.AccessUntil >= today)))
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.ReminderAttemptDay, today)
                .SetProperty(u => u.ReminderStatus, "Sending"), ct);
        if (affected != 1) return null;
        await tx.CommitAsync(ct);
        return summary;
    }

    private static async Task Record(VendorCheckDbContext context, Guid tenant, Recipient recipient, DateOnly today, bool success)
    {
        await using var tx = await context.Database.BeginTransactionAsync();
        await context.SetTenant(tenant);
        await context.SetEmail(recipient.Email);
        await context.Users.Where(u => u.UserId == recipient.UserId && u.TenantId == tenant
            && u.ReminderAttemptDay == today && u.ReminderStatus == "Sending")
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.ReminderStatus, success ? "Sent" : "Failed")
                .SetProperty(u => u.ReminderSentAt, u => success ? DateTimeOffset.UtcNow : u.ReminderSentAt));
        await tx.CommitAsync();
    }
}
