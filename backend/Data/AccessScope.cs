using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using VendorCheck.Api.Models;

namespace VendorCheck.Api.Data;

public static class AccessScope
{
    public static DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(7));

    public static Task SetEmail(this VendorCheckDbContext db, string email) =>
        db.Database.ExecuteSqlInterpolatedAsync($"SELECT set_config('vendorcheck.auth_email', {email}, true)");

    public static Task SetTenant(this VendorCheckDbContext db, Guid id) =>
        db.Database.ExecuteSqlInterpolatedAsync($"SELECT set_config('vendorcheck.tenant_id', {id.ToString()}, true)");

    // Price changes, saves and approvals share one vendor lock.
    public static Task<Vendor?> LockVendor(this VendorCheckDbContext db, Guid id, Guid vendorId, bool includeArchived = false) =>
        db.Vendors.FromSqlInterpolated($"""
            SELECT * FROM public."Vendors"
            WHERE "TenantId"={id} AND "VendorId"={vendorId} AND ({includeArchived} OR NOT "IsArchived") FOR UPDATE
            """).SingleOrDefaultAsync();

    public static async Task<IDbContextTransaction> BeginAdmin(this VendorCheckDbContext db, Account actor,
        System.Data.IsolationLevel isolation = System.Data.IsolationLevel.ReadCommitted)
    {
        if (actor.Role != "Admin") throw new UnauthorizedAccessException();
        var tx = await db.Database.BeginTransactionAsync(isolation);
        await db.SetEmail(actor.Email);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT set_config('vendorcheck.admin_id', {actor.UserId.ToString()}, true), set_config('vendorcheck.admin_revision', {actor.Revision.ToString()}, true)");
        return tx;
    }
}
