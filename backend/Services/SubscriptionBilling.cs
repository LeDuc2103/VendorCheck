using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;

namespace VendorCheck.Api.Services;

[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class)]
public sealed class AllowRenewalAttribute : Attribute;

[AttributeUsage(AttributeTargets.Method)]
public sealed class SePayEndpointAttribute : Attribute;

public static class SubscriptionBilling
{
    public static bool IsBuyer(Account actor) => actor.Role == "Owner" && actor.WorkRole == "Owner";
    public static bool CanBuy(Tenant tenant, string plan) =>
        !tenant.IsBlocked && tenant.AccessUntil.HasValue &&
        (tenant.Plan == plan || tenant.Plan == "Trial" || tenant.AccessUntil < AccessScope.Today ||
         (tenant.Plan == "Basic" && plan == "Pro"));

    // AccessUntil is inclusive. Keep all remaining days on renewal and on upgrades from Trial or Basic.
    public static DateOnly? Extend(DateOnly? current, int months, DateOnly today)
    {
        if (current == null || months is not (1 or 3 or 6 or 12)) return null;
        var start = current >= today ? current.Value.AddDays(1) : today;
        if (start.Year > 9998) return null;
        var end = start.AddMonths(months).AddDays(-1);
        return end.Year <= 9998 ? end : null;
    }

    // Customers can read prices, but only the console may take an UPDATE lock under RLS.
    public static async Task<PlanPrice> LockPrice(VendorCheckDbContext db, string plan, int months)
    {
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtext({plan}), {months})");
        return await db.PlanPrices.SingleAsync(p => p.Plan == plan && p.Months == months);
    }

    public static Task<Tenant?> LockCompany(VendorCheckDbContext db, Guid id) =>
        db.Tenants.FromSqlInterpolated($"""
            SELECT * FROM public."Tenants" WHERE "TenantId"={id} FOR UPDATE
            """).SingleOrDefaultAsync();

    public static string State(SubscriptionOrder order, DateTimeOffset now) =>
        order.Status == "Pending" && now >= order.ExpiresAt ? "Expired" : order.Status;

    public static bool ValidTransferTime(SubscriptionOrder order, DateTimeOffset transferred, DateTimeOffset now)
    {
        if (now < order.CreatedAt || now >= order.ExpiresAt ||
            transferred >= order.ExpiresAt || transferred > now.AddMinutes(5)) return false;
        if (transferred >= order.CreatedAt.AddSeconds(-1)) return true;

        // Some SePay transfers arrive with seconds truncated to :00. Accept only the
        // exact start of this order's creation minute, never a rolling 60-second grace period.
        var created = order.CreatedAt;
        var minuteStart = created.AddTicks(-(created.Ticks % TimeSpan.TicksPerMinute));
        return transferred == minuteStart;
    }

    public static object View(SubscriptionOrder order, DateTimeOffset now) => new
    {
        order.Code, order.Plan, order.Months, order.Amount, order.CreatedAt, order.ExpiresAt,
        order.PaidAt, order.AccessUntil, status = State(order, now)
    };
}

public sealed class SePaySettings
{
    private static string Read(string key) => Environment.GetEnvironmentVariable("VC_SEPAY_" + key)?.Trim() ?? "";
    private readonly string secret = Read("HMAC_SECRET");
    public string Bin { get; } = Read("BIN");
    public string Bank { get; } = Read("BANK");
    public string Number { get; } = Read("ACCOUNT");
    public string Holder { get; } = Read("HOLDER");
    public bool Enabled { get; } = Read("ENABLED") == "1";
    public bool BankReady => Regex.IsMatch(Bank, "^[a-zA-Z0-9]{2,64}$") &&
        Regex.IsMatch(Bin, "^[0-9]{6}$") && Regex.IsMatch(Number, "^[a-zA-Z0-9]{4,19}$") && Holder.Length is >= 2 and <= 100 && !Holder.Any(char.IsControl);
    public bool Signed => secret.Length is >= 32 and <= 512;
    public bool Ready => Enabled && BankReady && Signed;

    internal string ApiToken { get; } = Read("API_TOKEN");
    public bool ApiReady => Ready && ApiToken != secret && ApiToken.Length is >= 16 and <= 2048 &&
        ApiToken.All(c => char.IsAsciiLetterOrDigit(c) || "-._~+/=".Contains(c));

    public bool Matches(SubscriptionOrder order) => order.Bank == Bank && order.AccountNumber == Number;

    public bool Verify(string timestamp, string signature, byte[] body)
    {
        if (!Signed || timestamp.Length != 10 ||
            !long.TryParse(timestamp, NumberStyles.None, CultureInfo.InvariantCulture, out var unix) ||
            Math.Abs(DateTimeOffset.UtcNow.ToUnixTimeSeconds() - unix) > 300 ||
            signature.Length != 71 || !signature.StartsWith("sha256=", StringComparison.Ordinal)) return false;
        Span<byte> provided = stackalloc byte[32];
        if (Convert.FromHexString(signature.AsSpan(7), provided, out _, out var written) != System.Buffers.OperationStatus.Done ||
            written != provided.Length) return false;
        using var hmac = IncrementalHash.CreateHMAC(HashAlgorithmName.SHA256, Encoding.UTF8.GetBytes(secret));
        hmac.AppendData(Encoding.ASCII.GetBytes(timestamp + "."));
        hmac.AppendData(body);
        return CryptographicOperations.FixedTimeEquals(provided, hmac.GetHashAndReset());
    }
}
