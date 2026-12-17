using System.Security.Cryptography;
using System.Text;
using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.Repositories;
using Npgsql;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

public static class CloudSecrets
{
    public static byte[] DeriveKey(string purpose)
    {
        var secret = Environment.GetEnvironmentVariable("AUTH_SECRET")?.Trim();
        if (string.IsNullOrEmpty(secret) || secret.Length < 32)
            throw new InvalidOperationException("AUTH_SECRET (minimum 32 characters) is required in cloud mode.");
        return SHA256.HashData(Encoding.UTF8.GetBytes(purpose + ":" + secret));
    }
}

public sealed class CloudKeyRepository(ILogger<CloudKeyRepository> logger) : IXmlRepository
{
    private readonly byte[] key = CloudSecrets.DeriveKey("VendorCheck.DataProtection.v1");

    public IReadOnlyCollection<XElement> GetAllElements()
    {
        var list = new List<XElement>();
        var skipped = 0;
        using var conn = new NpgsqlConnection(LocalDatabase.Connection());
        conn.Open();
        using var cmd = new NpgsqlCommand(
            """SELECT "Xml" FROM public."DataProtectionKeys" ORDER BY "CreatedAt" ASC""", conn);
        using var reader = cmd.ExecuteReader();
        while (reader.Read())
        {
            var raw = reader.GetString(0);
            if (TryDecryptWith(key, raw, out var xml))
            {
                try
                {
                    list.Add(XElement.Parse(xml));
                    continue;
                }
                catch (System.Xml.XmlException) { }
            }
            skipped++;
        }
        if (skipped > 0)
            logger.LogWarning(
                "Skipped {Skipped} DataProtection key(s) unreadable with current AUTH_SECRET; loaded {Loaded} key(s).",
                skipped, list.Count);
        return list.AsReadOnly();
    }

    public void StoreElement(XElement element, string friendlyName)
    {
        var id = string.IsNullOrWhiteSpace(friendlyName)
            ? Guid.NewGuid().ToString("N")
            : friendlyName.Length > 64 ? friendlyName[..64] : friendlyName;
        var encrypted = EncryptWith(key, element.ToString(SaveOptions.DisableFormatting));
        using var conn = new NpgsqlConnection(LocalDatabase.Connection());
        conn.Open();
        using var cmd = new NpgsqlCommand(
            """
            INSERT INTO public."DataProtectionKeys" ("KeyId", "Xml")
            VALUES (@id, @xml)
            ON CONFLICT ("KeyId") DO NOTHING
            """, conn);
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("xml", encrypted);
        cmd.ExecuteNonQuery();
    }

    internal static string EncryptWith(byte[] keyBytes, string plaintext)
    {
        var plainBytes = Encoding.UTF8.GetBytes(plaintext);
        var nonce = RandomNumberGenerator.GetBytes(12);
        var cipher = new byte[plainBytes.Length];
        var tag = new byte[16];
        using var aes = new AesGcm(keyBytes, 16);
        aes.Encrypt(nonce, plainBytes, cipher, tag);
        var payload = new byte[12 + 16 + cipher.Length];
        Buffer.BlockCopy(nonce, 0, payload, 0, 12);
        Buffer.BlockCopy(tag, 0, payload, 12, 16);
        Buffer.BlockCopy(cipher, 0, payload, 28, cipher.Length);
        return "v1:" + Convert.ToBase64String(payload);
    }

    internal static bool TryDecryptWith(byte[] keyBytes, string encoded, out string plaintext)
    {
        plaintext = "";
        if (!encoded.StartsWith("v1:", StringComparison.Ordinal)) return false;
        byte[] payload;
        try { payload = Convert.FromBase64String(encoded[3..]); }
        catch (FormatException) { return false; }
        if (payload.Length < 28) return false;
        var nonce = payload.AsSpan(0, 12);
        var tag = payload.AsSpan(12, 16);
        var cipher = payload.AsSpan(28);
        var plain = new byte[cipher.Length];
        try
        {
            using var aes = new AesGcm(keyBytes, 16);
            aes.Decrypt(nonce, cipher, tag, plain);
            plaintext = Encoding.UTF8.GetString(plain);
            return true;
        }
        catch (CryptographicException)
        {
            return false;
        }
    }
}
