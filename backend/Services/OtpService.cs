using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Npgsql;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

public sealed record OtpMethod(string Channel, string Destination);
public sealed record OtpScope(Guid UserId, int Revision, Guid TenantId, int TenantRevision, string Purpose);
public sealed record OtpSent(string ChallengeId, string Channel, string Destination, int RetryAfter);
public sealed record OtpResult(int Status, OtpSent? Challenge = null, int RetryAfter = 0);

public sealed class OtpService(OtpConfiguration configuration, ILogger<OtpService> logger)
{
    private sealed record Route(string Channel, string Address, string Hint);
    private sealed record Pending(OtpScope Scope, Route Route, string Id, byte[] Digest,
        DateTimeOffset Expires, int Attempts = 5);
    private static readonly HttpClient Sms = new(new HttpClientHandler { AllowAutoRedirect = false });
    private readonly byte[] key = LocalDatabase.IsCloud
        ? CloudSecrets.DeriveKey("VendorCheck.Otp.v1")
        : RandomNumberGenerator.GetBytes(32);
    private readonly object gate = new();
    // Local app runs one API instance. Cloud mode persists challenges in PostgreSQL.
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

    private static byte[] ScopeHash(OtpScope scope) =>
        SHA256.HashData(Encoding.UTF8.GetBytes(
            $"{scope.UserId:N}:{scope.Revision}:{scope.TenantId:N}:{scope.TenantRevision}:{scope.Purpose}"));

    public async Task<OtpResult> Send(AppUser user, OtpScope scope, string channel, CancellationToken token)
    {
        var settings = Settings();
        var route = Routes(user, settings).FirstOrDefault(r => r.Channel == channel);
        if (route == null) return new(503);
        var now = DateTimeOffset.UtcNow;
        var id = RandomNumberGenerator.GetHexString(32);

        if (LocalDatabase.IsCloud)
        {
            var reserve = await ReserveCloud(user.UserId, scope, route, id, now, token);
            if (reserve != null) return reserve;
        }
        else
        {
            var slot = (user.UserId, scope.Purpose);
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
            var meta = channel == "email" && settings.Email is { } g
                ? $"appPass16={g.AppPassword.Length == 16}"
                : "-";
            logger.LogWarning("OTP delivery failed via {Channel} ({Meta}): {Error}",
                channel, meta, DescribeError(e));
            return new(502, RetryAfter: 60);
        }

        var digest = Hash(id, code);
        if (LocalDatabase.IsCloud)
        {
            var activated = await ActivateCloud(user.UserId, scope.Purpose, id, digest, token);
            if (!activated) return new(409);
        }
        else
        {
            var slot = (user.UserId, scope.Purpose);
            lock (gate)
            {
                if (!pending.TryGetValue(slot, out var current) || current.Id != id) return new(409);
                pending[slot] = current with { Digest = digest, Attempts = 5 };
            }
        }
        return new(202, new(id, channel, route.Hint, 60));
    }

    public async Task<bool> Verify(AppUser user, OtpScope scope, string id, string code)
    {
        var routes = Routes(user, Settings()).ToArray();
        if (LocalDatabase.IsCloud)
            return await VerifyCloud(user.UserId, scope, id, code, routes);

        var slot = (user.UserId, scope.Purpose);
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

    private static async Task<OtpResult?> ReserveCloud(Guid userId, OtpScope scope, Route route, string id,
        DateTimeOffset now, CancellationToken token)
    {
        await using var conn = new NpgsqlConnection(LocalDatabase.Connection());
        await conn.OpenAsync(token);
        await using var tx = await conn.BeginTransactionAsync(token);

        DateTimeOffset? existingExpires = null;
        DateTimeOffset windowStart = now;
        int windowCount = 0;

        await using (var sel = new NpgsqlCommand(
            """
            SELECT "ExpiresAt", "WindowStart", "WindowCount"
            FROM public."OtpChallenges"
            WHERE "UserId" = @u AND "Purpose" = @p
            FOR UPDATE
            """, conn, tx))
        {
            sel.Parameters.AddWithValue("u", userId);
            sel.Parameters.AddWithValue("p", scope.Purpose);
            await using var reader = await sel.ExecuteReaderAsync(token);
            if (await reader.ReadAsync(token))
            {
                existingExpires = reader.GetFieldValue<DateTimeOffset>(0);
                windowStart = reader.GetFieldValue<DateTimeOffset>(1);
                windowCount = reader.GetInt32(2);
            }
        }

        if (windowCount > 0 && windowStart > now.AddHours(-1))
        {
            if (windowCount >= 8)
                return new(429, RetryAfter: (int)Math.Ceiling((windowStart.AddHours(1) - now).TotalSeconds));
            windowCount++;
        }
        else
        {
            windowStart = now;
            windowCount = 1;
        }

        if (existingExpires.HasValue && existingExpires.Value.AddMinutes(-4) > now)
            return new(429, RetryAfter: (int)Math.Ceiling((existingExpires.Value.AddMinutes(-4) - now).TotalSeconds));

        await using (var upsert = new NpgsqlCommand(
            """
            INSERT INTO public."OtpChallenges"
                ("UserId","Purpose","ChallengeId","Channel","Destination","ScopeHash","CodeDigest","Attempts","ExpiresAt","WindowStart","WindowCount","UpdatedAt")
            VALUES (@u,@p,@id,@ch,@dest,@sh,@dig,0,@exp,@ws,@wc,@now)
            ON CONFLICT ("UserId","Purpose") DO UPDATE SET
                "ChallengeId" = EXCLUDED."ChallengeId",
                "Channel" = EXCLUDED."Channel",
                "Destination" = EXCLUDED."Destination",
                "ScopeHash" = EXCLUDED."ScopeHash",
                "CodeDigest" = EXCLUDED."CodeDigest",
                "Attempts" = 0,
                "ExpiresAt" = EXCLUDED."ExpiresAt",
                "WindowStart" = EXCLUDED."WindowStart",
                "WindowCount" = EXCLUDED."WindowCount",
                "UpdatedAt" = EXCLUDED."UpdatedAt"
            """, conn, tx))
        {
            upsert.Parameters.AddWithValue("u", userId);
            upsert.Parameters.AddWithValue("p", scope.Purpose);
            upsert.Parameters.AddWithValue("id", id);
            upsert.Parameters.AddWithValue("ch", route.Channel);
            upsert.Parameters.AddWithValue("dest", route.Address);
            upsert.Parameters.AddWithValue("sh", ScopeHash(scope));
            upsert.Parameters.AddWithValue("dig", Array.Empty<byte>());
            upsert.Parameters.AddWithValue("exp", now.AddMinutes(5));
            upsert.Parameters.AddWithValue("ws", windowStart);
            upsert.Parameters.AddWithValue("wc", windowCount);
            upsert.Parameters.AddWithValue("now", now);
            await upsert.ExecuteNonQueryAsync(token);
        }

        await tx.CommitAsync(token);
        return null;
    }

    private static async Task<bool> ActivateCloud(Guid userId, string purpose, string id, byte[] digest,
        CancellationToken token)
    {
        await using var conn = new NpgsqlConnection(LocalDatabase.Connection());
        await conn.OpenAsync(token);
        await using var cmd = new NpgsqlCommand(
            """
            UPDATE public."OtpChallenges"
            SET "CodeDigest" = @dig, "Attempts" = 5, "UpdatedAt" = @now
            WHERE "UserId" = @u AND "Purpose" = @p AND "ChallengeId" = @id
            """, conn);
        cmd.Parameters.AddWithValue("dig", digest);
        cmd.Parameters.AddWithValue("now", DateTimeOffset.UtcNow);
        cmd.Parameters.AddWithValue("u", userId);
        cmd.Parameters.AddWithValue("p", purpose);
        cmd.Parameters.AddWithValue("id", id);
        return await cmd.ExecuteNonQueryAsync(token) == 1;
    }

    private async Task<bool> VerifyCloud(Guid userId, OtpScope scope, string id, string code, Route[] routes)
    {
        var now = DateTimeOffset.UtcNow;
        await using var conn = new NpgsqlConnection(LocalDatabase.Connection());
        await conn.OpenAsync();
        await using var tx = await conn.BeginTransactionAsync();

        string? storedId = null, channel = null, destination = null;
        byte[]? scopeHash = null, codeDigest = null;
        int attempts = 0;
        DateTimeOffset expiresAt = default;

        await using (var sel = new NpgsqlCommand(
            """
            SELECT "ChallengeId","Channel","Destination","ScopeHash","CodeDigest","Attempts","ExpiresAt"
            FROM public."OtpChallenges"
            WHERE "UserId" = @u AND "Purpose" = @p
            FOR UPDATE
            """, conn, tx))
        {
            sel.Parameters.AddWithValue("u", userId);
            sel.Parameters.AddWithValue("p", scope.Purpose);
            await using var reader = await sel.ExecuteReaderAsync();
            if (!await reader.ReadAsync()) return false;
            storedId = reader.GetString(0);
            channel = reader.GetString(1);
            destination = reader.GetString(2);
            scopeHash = reader.GetFieldValue<byte[]>(3);
            codeDigest = reader.GetFieldValue<byte[]>(4);
            attempts = reader.GetInt32(5);
            expiresAt = reader.GetFieldValue<DateTimeOffset>(6);
        }

        if (storedId != id || attempts <= 0 || expiresAt <= now ||
            !CryptographicOperations.FixedTimeEquals(scopeHash, ScopeHash(scope)) ||
            !routes.Any(r => r.Channel == channel && r.Address == destination))
            return false;

        var matched = code.Length == 6 && code.All(char.IsAsciiDigit) &&
            codeDigest.Length == 32 &&
            CryptographicOperations.FixedTimeEquals(codeDigest, Hash(id, code));

        if (!matched)
        {
            await using var dec = new NpgsqlCommand(
                """
                UPDATE public."OtpChallenges"
                SET "Attempts" = "Attempts" - 1, "UpdatedAt" = @now
                WHERE "UserId" = @u AND "Purpose" = @p
                """, conn, tx);
            dec.Parameters.AddWithValue("now", now);
            dec.Parameters.AddWithValue("u", userId);
            dec.Parameters.AddWithValue("p", scope.Purpose);
            await dec.ExecuteNonQueryAsync();
            await tx.CommitAsync();
            return false;
        }

        await using (var consume = new NpgsqlCommand(
            """
            UPDATE public."OtpChallenges"
            SET "CodeDigest" = @empty, "Attempts" = 0, "ExpiresAt" = @past, "UpdatedAt" = @now
            WHERE "UserId" = @u AND "Purpose" = @p
            """, conn, tx))
        {
            consume.Parameters.AddWithValue("empty", Array.Empty<byte>());
            consume.Parameters.AddWithValue("past", now.AddMinutes(-10));
            consume.Parameters.AddWithValue("now", now);
            consume.Parameters.AddWithValue("u", userId);
            consume.Parameters.AddWithValue("p", scope.Purpose);
            await consume.ExecuteNonQueryAsync();
        }
        await tx.CommitAsync();
        return true;
    }

    private static string DescribeError(Exception error)
    {
        var parts = new List<string>();
        for (Exception? cur = error; cur != null && parts.Count < 5; cur = cur.InnerException)
        {
            var detail = cur switch
            {
                SmtpException smtp => $"{cur.GetType().Name}({smtp.StatusCode}): {cur.Message}",
                System.Net.Sockets.SocketException sock => $"{cur.GetType().Name}({sock.SocketErrorCode}): {cur.Message}",
                _ => $"{cur.GetType().Name}: {cur.Message}"
            };
            parts.Add(detail);
        }
        return string.Join(" -> ", parts);
    }

    private static async Task Mail(Gmail config, string to, string message, CancellationToken token)
    {
        var live = LocalDatabase.IsCloud || LocalDatabase.Name == "vendorcheck";
        using var client = new SmtpClient(live ? "smtp.gmail.com" : "127.0.0.1", live ? 587 : 5192)
        {
            EnableSsl = true,
            DeliveryMethod = SmtpDeliveryMethod.Network,
            UseDefaultCredentials = false,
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
        var host = LocalDatabase.IsCloud || LocalDatabase.Name == "vendorcheck"
            ? "https://api.twilio.com" : "https://127.0.0.1:5193";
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
