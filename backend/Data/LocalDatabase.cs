using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Npgsql;

namespace VendorCheck.Api.Data;

public sealed class LocalDatabase : IDesignTimeDbContextFactory<VendorCheckDbContext>
{
    public static bool IsCloud => !string.IsNullOrWhiteSpace(CloudUrl(migrate: false));

    public static string Name { get; } = Environment.GetEnvironmentVariable("VC_TEST_DATABASE") switch
    {
        null or "" => "vendorcheck",
        string test when test.StartsWith("vendorcheck_test_", StringComparison.Ordinal)
            && Guid.TryParseExact(test[17..], "N", out _) => test,
        _ => throw new InvalidOperationException("Invalid test database.")
    };

    private static string? CloudUrl(bool migrate)
    {
        if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("VC_TEST_DATABASE"))) return null;
        string[] keys = migrate
            ? ["VC_MIGRATE_DATABASE_URL", "DATABASE_URL_UNPOOLED", "DATABASE_URL"]
            : ["VC_APP_DATABASE_URL", "DATABASE_URL"];
        foreach (var key in keys)
        {
            var value = Environment.GetEnvironmentVariable(key)?.Trim();
            if (!string.IsNullOrEmpty(value)) return value;
        }
        return null;
    }

    public static string ParseConnection(string raw)
    {
        if (raw.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) ||
            raw.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
        {
            var uri = new Uri(raw);
            var userInfo = uri.UserInfo.Split(':', 2);
            var builder = new NpgsqlConnectionStringBuilder
            {
                Host = uri.Host,
                Port = uri.Port > 0 ? uri.Port : 5432,
                Database = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/')),
                Username = userInfo.Length > 0 ? Uri.UnescapeDataString(userInfo[0]) : "",
                Password = userInfo.Length > 1 ? Uri.UnescapeDataString(userInfo[1]) : "",
                SslMode = uri.Host is "127.0.0.1" or "localhost" ? SslMode.Prefer : SslMode.Require,
                Timeout = 10,
                IncludeErrorDetail = false
            };
            if (!string.IsNullOrEmpty(uri.Query))
            {
                foreach (var pair in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
                {
                    var parts = pair.Split('=', 2);
                    var k = Uri.UnescapeDataString(parts[0]).ToLowerInvariant();
                    var v = parts.Length > 1 ? Uri.UnescapeDataString(parts[1]) : "";
                    if (k == "sslmode" && Enum.TryParse<SslMode>(v.Replace("-", ""), ignoreCase: true, out var mode))
                        builder.SslMode = mode;
                    else if (k == "channel_binding" && Enum.TryParse<ChannelBinding>(v, ignoreCase: true, out var cb))
                        builder.ChannelBinding = cb;
                }
            }
            return builder.ConnectionString;
        }
        return new NpgsqlConnectionStringBuilder(raw) { IncludeErrorDetail = false }.ConnectionString;
    }

    // The API never uses the migration owner's credentials.
    public static string Connection(bool migrate = false)
    {
        if (CloudUrl(migrate) is string cloud) return ParseConnection(cloud);
        return new NpgsqlConnectionStringBuilder
        {
            Host = "127.0.0.1",
            Port = 55432,
            Database = Name,
            Username = migrate ? "vendorcheck_owner" : "vendorcheck_app",
            Passfile = migrate ? CredentialFiles.Resolve("VC_OWNER_PASSWORD_FILE", "owner.pgpass")
                : Name == "vendorcheck" ? CredentialFiles.Resolve("VC_APP_PASSWORD_FILE", "app.pgpass")
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VendorCheck", Name + ".pgpass"),
            Timeout = 3,
            IncludeErrorDetail = false
        }.ConnectionString;
    }

    public VendorCheckDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<VendorCheckDbContext>().UseNpgsql(Connection(migrate: true)).Options);
}
