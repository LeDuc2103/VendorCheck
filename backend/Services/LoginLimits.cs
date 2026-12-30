using System.Net;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

namespace VendorCheck.Api.Services;

public sealed class LoginLimits : IRateLimiterPolicy<IPAddress>
{
    // The IP gate runs before model binding. Use the connection after trusted proxy processing.
    public RateLimitPartition<IPAddress> GetPartition(HttpContext context) =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.MapToIPv6() ?? IPAddress.IPv6None,
            static _ => new FixedWindowRateLimiterOptions { PermitLimit = 240, Window = TimeSpan.FromMinutes(1) });

    public Func<OnRejectedContext, CancellationToken, ValueTask> OnRejected => static (context, _) =>
    {
        Reject(context.HttpContext.Response, context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait)
            ? (int)Math.Ceiling(wait.TotalSeconds) : 60);
        return ValueTask.CompletedTask;
    };

    private static void Reject(HttpResponse response, int seconds)
    {
        response.Headers.RetryAfter = Math.Max(1, seconds).ToString(System.Globalization.CultureInfo.InvariantCulture);
        response.Headers["X-VendorCheck-Limit"] = "login";
    }

    internal sealed class Window(long expires)
    {
        public long Expires { get; } = expires;
        public int Used { get; set; }
    }

    private readonly Lock gate = new();
    private readonly Dictionary<string, Window> attempts = [];
    private long nextCleanup;

    // Count valid login requests even for unknown emails, before database access and password hashing.
    internal Window? Begin(string email, HttpResponse response)
    {
        lock (gate)
        {
            var now = Environment.TickCount64;
            if (now >= nextCleanup)
            {
                foreach (var pair in attempts)
                    if (pair.Value.Expires <= now) attempts.Remove(pair.Key);
                nextCleanup = now + 5_000;
            }
            if (!attempts.TryGetValue(email, out var window) || window.Expires <= now)
            {
                // A stream of distinct addresses must not grow process memory without bound.
                if (window == null && attempts.Count >= 8192)
                {
                    Reject(response, 60);
                    return null;
                }
                attempts[email] = window = new Window(now + 60_000);
            }
            if (window.Used >= 12)
            {
                Reject(response, (int)Math.Ceiling((window.Expires - now) / 1000d));
                return null;
            }
            window.Used++;
            return window;
        }
    }

    internal void Verified(string email, Window window)
    {
        lock (gate)
        {
            // A late OTP response must not erase attempts from a more recent window.
            if (attempts.GetValueOrDefault(email) == window) attempts.Remove(email);
        }
    }
}
