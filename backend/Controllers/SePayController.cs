using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VendorCheck.Api.Services;

namespace VendorCheck.Api.Controllers;

[ApiController, AllowAnonymous]
public sealed class SePayController(SubscriptionPayments payments, SePaySettings settings) : ControllerBase
{
    private sealed record Transfer(long Id, string? Gateway, string? AccountNumber, string? SubAccount,
        string? Code, string? TransferType, decimal TransferAmount, string? TransactionDate, string? ReferenceCode);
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

        var payment = new SePayPayment(transfer.Id, null, SePayPayment.Reference(transfer.ReferenceCode),
            (long)transfer.TransferAmount, transferred);
        await payments.Record(code, [payment], null, false, token);
        return Acknowledge();
    }
}
