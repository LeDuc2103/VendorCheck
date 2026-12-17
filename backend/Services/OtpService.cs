using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

public sealed record OtpMethod(string Channel, string Destination);
public sealed record OtpScope(Guid UserId, int Revision, Guid TenantId, int TenantRevision, string Purpose);
public sealed record OtpSent(string ChallengeId, string Channel, string Destination, int RetryAfter);
public sealed record OtpResult(int Status, OtpSent? Challenge = null, int RetryAfter = 0);

public sealed class OtpService(OtpConfiguration configuration)
{
    private sealed record Route(string Channel, string Address, string Hint);
    private sealed record Pending(OtpScope Scope, Route Route, string Id, byte[] Digest,
        DateTimeOffset Expires, int Attempts = 5);
    private static readonly HttpClient Sms = new(new HttpClientHandler { AllowAutoRedirect = false });
    private readonly byte[] key = RandomNumberGenerator.GetBytes(32);
    private readonly object gate = new();
    // Local app runs one API instance. A restart invalidates all pending codes.
    private readonly Dictionary<(Guid, string), Pending> pending = [];
    private readonly Dictionary<Guid, Queue<DateTimeOffset>> sends = [];

    private OtpSettings Settings()
    {
        try { return configuration.Read(); }
        catch (Exception e) when (e is CryptographicException or IOException or UnauthorizedAccessException or JsonException)
        {
            return new();
        }
    }

    private static IEnumerable<Route> Routes(AppUser user, OtpSettings settings)
    {
        var admin = user.Role == "Admin";
        var email = admin ? settings.Email?.AdminEmail : user.Email;
        if (settings.Email != null && email != null && OtpConfiguration.CanReceiveMail(email))
            yield return new("email", email, email[..1] + "***" + email[email.LastIndexOf('@')..]);
        var phone = admin ? settings.Sms?.AdminPhone : user.Phone;
        if (settings.Sms != null && phone != null)
            yield return new("sms", phone, "••• ••• " + phone[^4..]);
    }

    public OtpMethod[] Methods(AppUser user) =>
        Routes(user, Settings()).Select(r => new OtpMethod(r.Channel, r.Hint)).ToArray();

    private byte[] Hash(string id, string code) =>
        HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(id + ":" + code));

    public async Task<OtpResult> Send(AppUser user, OtpScope scope, string channel, CancellationToken token)
    {
        var settings = Settings();
        var route = Routes(user, settings).FirstOrDefault(r => r.Channel == channel);
        if (route == null) return new(503);
        var slot = (user.UserId, scope.Purpose);
        var now = DateTimeOffset.UtcNow;
        var id = RandomNumberGenerator.GetHexString(32);
        lock (gate)
        {
            foreach (var k in pending.Where(p => p.Value.Expires <= now).Select(p => p.Key).ToArray())
                pending.Remove(k);
            foreach (var k in sends.Where(p => p.Value.Last() <= now.AddHours(-1)).Select(p => p.Key).ToArray())
                sends.Remove(k);
            if (!sends.TryGetValue(user.UserId, out var history)) sends[user.UserId] = history = new();
            while (history.TryPeek(out var sent) && sent <= now.AddHours(-1)) history.Dequeue();
            if (history.Count >= 8)
                return new(429, RetryAfter: (int)Math.Ceiling((history.Peek().AddHours(1) - now).TotalSeconds));
            if (pending.TryGetValue(slot, out var old) && old.Expires.AddMinutes(-4) > now)
                return new(429, RetryAfter: (int)Math.Ceiling((old.Expires.AddMinutes(-4) - now).TotalSeconds));
            history.Enqueue(now);
            // Reserve the slot before contacting the provider. A failed send cannot yield a usable code.
            pending[slot] = new(scope, route, id, [], now.AddMinutes(5), 0);
        }
        var code = RandomNumberGenerator.GetInt32(1_000_000).ToString("D6", CultureInfo.InvariantCulture);
        var message = "VendorCheck: " + code + (scope.Purpose == "login" ? " de dang nhap." :
            $" de XOA doanh nghiep {scope.TenantId.ToString("N")[..8]}.") + " Hieu luc 5 phut. Khong chia se ma.";
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            timeout.CancelAfter(TimeSpan.FromSeconds(15));
            if (channel == "email") await Mail(settings.Email!, route.Address, message, timeout.Token);
            else await Text(settings.Sms!, route.Address, message, timeout.Token);
        }
        catch (Exception e) when (e is SmtpException or HttpRequestException or OperationCanceledException
            or IOException or System.Net.Sockets.SocketException or System.Security.Authentication.AuthenticationException)
        {
            return new(502, RetryAfter: 60);
        }
        lock (gate)
        {
            if (!pending.TryGetValue(slot, out var current) || current.Id != id) return new(409);
            pending[slot] = current with { Digest = Hash(id, code), Attempts = 5 };
        }
        return new(202, new(id, channel, route.Hint, 60));
    }

    public bool Verify(AppUser user, OtpScope scope, string id, string code)
    {
        var slot = (user.UserId, scope.Purpose);
        var routes = Routes(user, Settings()).ToArray();
        lock (gate)
        {
            if (!pending.TryGetValue(slot, out var entry) || entry.Id != id || entry.Scope != scope ||
                entry.Attempts == 0 || entry.Expires <= DateTimeOffset.UtcNow || !routes.Contains(entry.Route))
                return false;
            if (code.Length != 6 || !code.All(char.IsAsciiDigit) ||
                !CryptographicOperations.FixedTimeEquals(entry.Digest, Hash(id, code)))
            {
                pending[slot] = entry with { Attempts = entry.Attempts - 1 };
                return false;
            }
            pending.Remove(slot);
            return true;
        }
    }

    private static async Task Mail(Gmail config, string to, string message, CancellationToken token)
    {
        var live = LocalDatabase.Name == "vendorcheck";
        using var client = new SmtpClient(live ? "smtp.gmail.com" : "127.0.0.1", live ? 587 : 5192)
        {
            EnableSsl = true,
            Credentials = new NetworkCredential(config.Sender, config.AppPassword)
        };
        using var mail = new MailMessage(config.Sender, to, "VendorCheck - Ma xac thuc", message)
        {
            BodyEncoding = Encoding.ASCII,
            BodyTransferEncoding = System.Net.Mime.TransferEncoding.SevenBit
        };
        await client.SendMailAsync(mail, token);
    }

    private static async Task Text(Twilio config, string to, string message, CancellationToken token)
    {
        var host = LocalDatabase.Name == "vendorcheck" ? "https://api.twilio.com" : "https://127.0.0.1:5193";
        var url = $"{host}/2010-04-01/Accounts/{config.AccountSid}/Messages.json";
        var sender = config.From.StartsWith("MG", StringComparison.Ordinal) ? "MessagingServiceSid" : "From";
        using var request = new HttpRequestMessage(HttpMethod.Post, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Basic",
            Convert.ToBase64String(Encoding.ASCII.GetBytes(config.AccountSid + ":" + config.Token)));
        request.Content = new FormUrlEncodedContent(new Dictionary<string, string>
            { ["To"] = to, [sender] = config.From, ["Body"] = message });
        using var response = await Sms.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
        response.EnsureSuccessStatusCode();
    }
}
