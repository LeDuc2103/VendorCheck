using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

public sealed record SePayLookup(IReadOnlyList<SePayPayment> Payments, bool Ambiguous);

// One process-wide client. Only the isolated, randomly named test database uses the loopback fixture.
public sealed class SePayClient(SePaySettings settings, ILogger<SePayClient> logger) : IDisposable
{
    private readonly HttpClient client = new(new SocketsHttpHandler
    {
        AllowAutoRedirect = false, UseCookies = false, PooledConnectionLifetime = TimeSpan.FromMinutes(5)
    })
    {
        BaseAddress = new Uri(LocalDatabase.Name == "vendorcheck"
            ? "https://userapi.sepay.vn/v2/" : "http://127.0.0.1:5194/v2/"),
        Timeout = TimeSpan.FromSeconds(4), MaxResponseContentBufferSize = 256 * 1024
    };
    private readonly object gate = new();
    private DateTimeOffset available;
    public DateTimeOffset RetryAt { get { lock (gate) return available; } }
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower, MaxDepth = 10, AllowDuplicateProperties = false
    };
    private sealed record Page(string? Status, Row?[]? Data, Meta? Meta);
    private sealed record Meta(Paging? Pagination);
    private sealed record Paging(int? CurrentPage, int? Total, bool? HasMore);
    private sealed record Row(Guid Id, string? BankBrandName, string? AccountNumber, string? Va, Guid? VaId,
        string? Code, string? TransferType, long? AmountIn, long? AmountOut, string? TransactionDate,
        string? ReferenceNumber);

    private void BackOff(TimeSpan delay)
    {
        lock (gate)
        {
            var until = DateTimeOffset.UtcNow + delay;
            if (available < until) available = until;
        }
    }

    public async Task<SePayLookup?> Find(SubscriptionOrder order, CancellationToken token)
    {
        if (!settings.ApiReady || !settings.Matches(order)) return null;
        lock (gate)
        {
            if (DateTimeOffset.UtcNow < available) return null;
            available = DateTimeOffset.UtcNow.AddMilliseconds(400);
        }
        var from = order.CreatedAt.ToOffset(TimeSpan.FromHours(7)).AddMinutes(-1);
        var date = Uri.EscapeDataString(from.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture));
        // Query one order. Do not send buyer details, and never trust a substring match in q.
        using var request = new HttpRequestMessage(HttpMethod.Get,
            $"transactions?q={Uri.EscapeDataString(order.Code)}&transfer_type=in&transaction_date_from={date}&page=1&per_page=100");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer",
            LocalDatabase.Name == "vendorcheck" ? settings.ApiToken : "local-test-only");
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        try
        {
            using var response = await client.SendAsync(request, token);
            if (response.StatusCode != HttpStatusCode.OK)
            {
                var retry = response.Headers.RetryAfter;
                var wait = retry?.Delta ?? (retry?.Date - DateTimeOffset.UtcNow) ?? TimeSpan.FromSeconds(30);
                BackOff(TimeSpan.FromSeconds(Math.Clamp(wait.TotalSeconds, 1, 86400)));
                logger.LogWarning("SePay transaction lookup returned {Status}", (int)response.StatusCode);
                return null;
            }
            var page = JsonSerializer.Deserialize<Page>(await response.Content.ReadAsByteArrayAsync(token), Json);
            if (page?.Status != "success" || page.Data == null || page.Data.Length > 100 ||
                page.Meta?.Pagination is not { CurrentPage: 1, HasMore: not null, Total: >= 0 } pagination)
                return null;

            // A partial response can never prove uniqueness. Only matched incoming rows
            // are eligible for a review. No unrelated statement data leaves this method.
            var ambiguous = pagination.HasMore == true || pagination.Total != page.Data.Length;
            var matches = new Dictionary<Guid, SePayPayment>();
            foreach (var row in page.Data)
            {
                if (row == null) { ambiguous = true; continue; }
                if (!string.Equals(row.Code?.Trim(), order.Code, StringComparison.OrdinalIgnoreCase) ||
                    !string.Equals(row.BankBrandName, order.Bank, StringComparison.OrdinalIgnoreCase) ||
                    row.AccountNumber != order.AccountNumber || row.VaId != null || !string.IsNullOrWhiteSpace(row.Va) ||
                    row.TransferType != "in") continue;
                if (row.Id == Guid.Empty || row.AmountIn is not > 0 || row.AmountOut != 0 ||
                    !DateTime.TryParseExact(row.TransactionDate, "yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture,
                        DateTimeStyles.None, out var local)) { ambiguous = true; continue; }
                var reference = SePayPayment.Reference(row.ReferenceNumber);
                var payment = new SePayPayment(null, row.Id, reference, row.AmountIn.Value,
                    new DateTimeOffset(local, TimeSpan.FromHours(7)).ToUniversalTime());
                if (!matches.TryAdd(row.Id, payment) || reference == null) ambiguous = true;
            }
            if (ambiguous && matches.Count == 0) return null;
            return new(matches.Values.ToArray(), ambiguous || matches.Count > 1);
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or TaskCanceledException)
        {
            token.ThrowIfCancellationRequested();
            logger.LogWarning("SePay transaction lookup unavailable ({Category})", ex.GetType().Name);
            BackOff(TimeSpan.FromSeconds(5));
            return null;
        }
    }

    public void Dispose() => client.Dispose();
}
