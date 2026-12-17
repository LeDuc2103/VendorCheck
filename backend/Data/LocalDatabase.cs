using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Npgsql;

namespace VendorCheck.Api.Data;

public sealed class LocalDatabase : IDesignTimeDbContextFactory<VendorCheckDbContext>
{
    public static string Name { get; } = Environment.GetEnvironmentVariable("VC_TEST_DATABASE") switch
    {
        null or "" => "vendorcheck",
        string test when test.StartsWith("vendorcheck_test_", StringComparison.Ordinal)
            && Guid.TryParseExact(test[17..], "N", out _) => test,
        _ => throw new InvalidOperationException("Invalid test database.")
    };

    // The API never uses the migration owner's credentials.
    public static string Connection(bool migrate = false) => new NpgsqlConnectionStringBuilder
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

    public VendorCheckDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<VendorCheckDbContext>().UseNpgsql(Connection(migrate: true)).Options);
}
