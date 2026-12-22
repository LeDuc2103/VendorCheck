using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using System.Security.Cryptography;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;

namespace VendorCheck.Api.Services;

public sealed class AuthService(VendorCheckDbContext db, OtpService otp)
{
    private static readonly PasswordHasher<AppUser> Hasher =
        new(Options.Create(new PasswordHasherOptions { IterationCount = 210_000 }));
    private static readonly AppUser Missing = new() { Email = "" };
    private static readonly string MissingHash = Hasher.HashPassword(Missing, Guid.NewGuid().ToString());

    public static bool InvalidEmail(string email) =>
        email.Any(c => char.IsWhiteSpace(c) || char.IsControl(c)) ||
        !System.Net.Mail.MailAddress.TryCreate(email, out var address) || address.Address != email;

    public static string TemporaryPassword(AppUser user)
    {
        var password = Convert.ToBase64String(RandomNumberGenerator.GetBytes(24));
        user.PasswordHash = Hasher.HashPassword(user, password);
        user.MustChangePassword = true;
        user.Revision++;
        return password;
    }

    // Local provisioning runs as the migration owner. There is no web route for this.
    public static async Task CreateAdmin()
    {
        var password = Console.ReadLine();
        if (string.IsNullOrWhiteSpace(password) || password.Length is < 24 or > 128)
            throw new InvalidOperationException("Invalid bootstrap input.");
        await using var db = new LocalDatabase().CreateDbContext([]);
        var tenant = new Tenant { TenantId = Guid.NewGuid(), Name = "VendorCheck" };
        var user = new AppUser { UserId = Guid.NewGuid(), TenantId = tenant.TenantId,
            Role = "Admin", Email = "admin@vendorcheck.local", MustChangePassword = true };
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetEmail(user.Email);
        await db.SetTenant(tenant.TenantId);
        if (await db.Users.AnyAsync()) throw new InvalidOperationException("Admin already exists.");
        user.PasswordHash = Hasher.HashPassword(user, password);
        db.AddRange(tenant, user);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
    }

    // Local or cloud emergency recovery running as the migration owner. Never exposed over HTTP.
    public static async Task ResetAdmin()
    {
        var password = Console.ReadLine();
        if (string.IsNullOrWhiteSpace(password) || password.Length is < 24 or > 128)
            throw new InvalidOperationException("Invalid recovery input.");
        await using var db = new LocalDatabase().CreateDbContext([]);
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetEmail("admin@vendorcheck.local");
        var user = await db.Users.SingleOrDefaultAsync(u => u.Role == "Admin" && u.Email == "admin@vendorcheck.local")
            ?? throw new InvalidOperationException("Admin account not found.");
        await db.SetTenant(user.TenantId);
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT set_config('vendorcheck.admin_id', {user.UserId.ToString()}, true)");
        var tenant = await db.Tenants.SingleAsync(t => t.TenantId == user.TenantId);
        user.PasswordHash = Hasher.HashPassword(user, password);
        user.MustChangePassword = true;
        user.IsBlocked = false;
        user.Revision++;
        tenant.IsBlocked = false;
        db.AdminEvents.Add(new AdminEvent
        {
            ActorId = user.UserId,
            TenantId = user.TenantId,
            TargetId = user.UserId,
            Action = "Khôi phục mật khẩu quản trị",
            Reason = "CLI khôi phục quản trị"
        });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
    }

    public async Task<LoginResult> Login(LoginRequest input, CancellationToken token)
    {
        var email = input.Email.Trim().ToLowerInvariant();
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetEmail(email);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Email == email);
        var check = Hasher.VerifyHashedPassword(user ?? Missing, user?.PasswordHash ?? MissingHash, input.Password);
        if (user is null || check == PasswordVerificationResult.Failed) return new(401);

        await db.SetTenant(user.TenantId);
        var tenant = await db.Tenants.SingleAsync(t => t.TenantId == user.TenantId);
        if (user.IsBlocked || tenant.IsBlocked || (tenant.AccessUntil < AccessScope.Today &&
            (user.Role != "Owner" || user.WorkRole != "Owner"))) return new(403);
        if (user.MustChangePassword && input.NewPassword is null) return new(428);
        if (input.NewPassword is string replacement &&
            (string.IsNullOrWhiteSpace(replacement) || replacement == input.Password)) return new(400);

        var scope = new OtpScope(user.UserId, user.Revision, user.TenantId, tenant.Revision, "login");
        if (input.ChallengeId is null)
        {
            if (input.Code != null) return new(400);
            await tx.CommitAsync(token);
            if (input.Channel == null)
                return new(202, Challenge: new { methods = otp.Methods(user), admin = user.Role == "Admin" });
            var result = await otp.Send(user, scope, input.Channel, token);
            return new(result.Status, Challenge: result.Challenge, RetryAfter: result.RetryAfter);
        }
        if (input.Channel != null || input.Code == null) return new(400);
        if (!await otp.Verify(user, scope, input.ChallengeId, input.Code)) return new(401);

        if (input.NewPassword != null)
        {
            user.PasswordHash = Hasher.HashPassword(user, input.NewPassword);
            user.MustChangePassword = false;
        }
        if (input.NewPassword != null || user.Role == "Admin") user.Revision++;
        user.VerifiedRevision = user.Revision;
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return new(409); }
        await tx.CommitAsync();
        return new(200, new(user.UserId, tenant.TenantId, tenant.Name, user.Email, user.Role,
            user.Revision, tenant.Revision, tenant.AccessUntil, tenant.Plan, user.WorkRole));
    }

    public async Task Logout(Account actor)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetEmail(actor.Email);
        await db.SetTenant(actor.TenantId);
        await db.Users.Where(u => u.UserId == actor.UserId && u.TenantId == actor.TenantId &&
            u.Revision == actor.Revision).ExecuteUpdateAsync(s => s.SetProperty(u => u.Revision, u => u.Revision + 1));
        await tx.CommitAsync();
    }

    public async Task<Account?> ValidateSession(Account account, bool allowRenewal)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetEmail(account.Email);
        if (!await db.Users.AnyAsync(u => u.UserId == account.UserId && u.Email == account.Email &&
            u.TenantId == account.TenantId && u.Role == account.Role && u.WorkRole == account.WorkRole && !u.IsBlocked &&
            !u.MustChangePassword && u.VerifiedRevision == u.Revision && u.Revision == account.Revision)) return null;
        await db.SetTenant(account.TenantId);
        var tenant = await db.Tenants.AsNoTracking().SingleOrDefaultAsync(t => t.TenantId == account.TenantId);
        if (tenant == null || tenant.IsBlocked) return null;
        if (tenant.AccessUntil < AccessScope.Today && !(allowRenewal && SubscriptionBilling.IsBuyer(account))) return null;
        if (tenant.Revision == account.TenantRevision) return account;

        // Keep the paying owner's authenticated checkout alive only across its own payment.
        // Manual changes, a block or a second change still revoke old cookies.
        if (!SubscriptionBilling.IsBuyer(account) || tenant.Revision != account.TenantRevision + 1) return null;
        var recent = DateTimeOffset.UtcNow.AddMinutes(-30);
        if (!await db.SubscriptionOrders.AnyAsync(o => o.TenantId == account.TenantId &&
            o.BuyerId == account.UserId && o.TenantRevision == account.TenantRevision && o.Status == "Paid" &&
            o.PaidAt >= recent && o.AccessUntil == tenant.AccessUntil && o.Plan == tenant.Plan)) return null;
        return account with { TenantRevision = tenant.Revision, Plan = tenant.Plan, AccessUntil = tenant.AccessUntil };
    }
}
