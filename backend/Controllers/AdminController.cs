using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;
using VendorCheck.Api.Services;

namespace VendorCheck.Api.Controllers;

[ApiController, Authorize(Policy = "Console")]
[Route("api/v1/admin")]
[RequestSizeLimit(4096)]
public sealed partial class AdminController(VendorCheckDbContext db, OtpService otp) : ControllerBase
{
    private Account Actor => AuthController.Current(User);
    private VendorCheckDbContext Database => db;
    private record Plan(string Name, int? Users, int? Vendors);
    private static readonly Plan[] Plans = [new("Trial", 2, 3), new("Basic", 5, 10), new("Pro", null, null)];
    public record PurgeInput([Required, MaxLength(200)] string Confirmation, [Required, Length(6,6)] string Code,
        int Revision, [Required, Length(32,32)] string ChallengeId);
    public record PurgeSendInput([Required, MaxLength(200)] string Confirmation, int Revision,
        [Required, RegularExpression("^(email|sms)$")] string Channel);
    public record CompanyInput([Required, MaxLength(200)] string Name, DateOnly AccessUntil, string Plan = "Trial");
    public record UserInput([Required, EmailAddress, MaxLength(254)] string Email,
        [Required, MaxLength(32)] string Phone, string WorkRole = "Owner");
    public record WorkRoleInput([Required] string WorkRole);
    public record PhoneInput([Required, MaxLength(32)] string Phone);
    public record AccessInput(bool? Blocked, DateOnly? AccessUntil, string? Plan, int? Revision);
    public record VendorInput([Required, MaxLength(64)] string Code,
        [Required, MaxLength(200)] string Name);
    public record ReasonInput([Required, MaxLength(300)] string Reason)
    {
        public bool Invalid() => Reason.Trim().Length < 5 || Reason.Any(char.IsControl);
    }

    [HttpGet]
    public async Task<IActionResult> Dashboard()
    {
        await using var tx = await db.BeginAdmin(Actor);
        var own = Actor.TenantId;
        var companies = await db.Tenants.Where(t => t.TenantId != own).OrderBy(t => t.Name)
            .Select(t => new { t.TenantId, t.Name, t.IsBlocked, t.AccessUntil, t.Plan, t.PurgeAfter, t.Revision }).ToArrayAsync();
        var users = await db.Users.Where(u => u.TenantId != own && u.Role == "Owner").OrderBy(u => u.Email)
            .Select(u => new { u.UserId, u.TenantId, u.Email, u.Phone, u.WorkRole, u.IsBlocked, u.MustChangePassword }).ToArrayAsync();
        var events = await db.AdminEvents.OrderByDescending(e => e.CreatedAt).Take(100).ToArrayAsync();
        var actor = await db.Users.SingleAsync(u => u.UserId == Actor.UserId);
        var cutoff = DateTimeOffset.UtcNow.AddDays(-90);
        var newTrials = await db.TrialRequests.CountAsync(x => x.Status == "New" && x.CreatedAt > cutoff);
        return Ok(new { today = AccessScope.Today, plans = Plans, companies, users, events, newTrials, methods = otp.Methods(actor) });
    }

    private void Log(Guid tenantId, Guid targetId, string action, string? reason = null) =>
        db.AdminEvents.Add(new AdminEvent { ActorId = Actor.UserId, TenantId = tenantId,
            TargetId = targetId, Action = action, Reason = reason });

    private async Task<IActionResult> Save(object value)
    {
        try
        {
            await db.SaveChangesAsync();
            await db.Database.CommitTransactionAsync();
            return Ok(value);
        }
        catch (DbUpdateConcurrencyException) { return Conflict(); }
        catch (DbUpdateException e) when (e.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation }) { return Conflict(); }
    }

    private async Task<Tenant?> Customer(Guid id) =>
        id == Actor.TenantId ? null : await db.Tenants.SingleOrDefaultAsync(t => t.TenantId == id);

    // Check capacity and mutate under the same tenant lock, including reactivation.
    private async Task<Tenant?> LockCustomer(Guid id)
    {
        if (id == Actor.TenantId) return null;
        return await db.Tenants.FromSqlInterpolated(
            $"SELECT * FROM public.\"Tenants\" WHERE \"TenantId\" = {id} FOR UPDATE").SingleOrDefaultAsync();
    }

    private async Task<bool> Full(Tenant tenant, bool vendor)
    {
        var plan = Plans.Single(p => p.Name == tenant.Plan);
        if (vendor)
            return plan.Vendors is int max && await db.Vendors.CountAsync(v =>
                v.TenantId == tenant.TenantId && !v.IsArchived) >= max;
        return plan.Users is int limit && await db.Users.CountAsync(u =>
            u.TenantId == tenant.TenantId && !u.IsBlocked) >= limit;
    }

    [HttpPost("companies")]
    public async Task<IActionResult> CreateCompany(CompanyInput input)
    {
        if (input.Name.Any(char.IsControl) || input.AccessUntil < AccessScope.Today ||
            input.AccessUntil.Year > 9998 || !Plans.Any(p => p.Name == input.Plan)) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor);
        var tenant = new Tenant { TenantId = Guid.NewGuid(), Name = input.Name.Trim(), Plan = input.Plan, AccessUntil = input.AccessUntil };
        db.Add(tenant);
        Log(tenant.TenantId, tenant.TenantId, "Tạo doanh nghiệp");
        return await Save(new { tenant.TenantId });
    }

    [HttpPost("companies/{id:guid}/access")]
    public async Task<IActionResult> Access(Guid id, AccessInput input)
    {
        if ((input.Blocked.HasValue ? 1 : 0) + (input.AccessUntil.HasValue ? 1 : 0) +
            (input.Plan != null ? 1 : 0) != 1 || input.AccessUntil?.Year > 9998) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor);
        var tenant = await LockCustomer(id);
        if (tenant == null) return NotFound();
        if (input.Revision.HasValue && tenant.Revision != input.Revision) return Conflict();
        if (input.Blocked is bool blocked)
        {
            tenant.IsBlocked = blocked;
            Log(id, id, blocked ? "Khóa doanh nghiệp" : "Mở khóa doanh nghiệp");
        }
        else if (input.Plan != null)
        {
            if (!Plans.Any(p => p.Name == input.Plan)) return BadRequest();
            tenant.Plan = input.Plan;
            Log(id, id, "Chuyển gói " + input.Plan);
        }
        else
        {
            tenant.AccessUntil = input.AccessUntil;
            Log(id, id, $"Đặt hạn sử dụng đến {input.AccessUntil:dd/MM/yyyy}");
        }
        tenant.Revision++;
        await db.SetTenant(id);
        await db.SubscriptionOrders.Where(o => o.TenantId == id && o.Status == "Pending")
            .ExecuteUpdateAsync(u => u.SetProperty(o => o.Status, "Cancelled"));
        return await Save(new { id });
    }

    [HttpPost("companies/{id:guid}/users")]
    public async Task<IActionResult> CreateUser(Guid id, UserInput input)
    {
        if (!WorkRoles.Valid(input.WorkRole) || !OtpConfiguration.CanReceiveMail(input.Email)) return BadRequest();
        var phone = OtpConfiguration.NormalizePhone(input.Phone);
        if (phone == null) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor);
        var tenant = await LockCustomer(id);
        if (tenant == null) return NotFound();
        if (await Full(tenant, false)) return StatusCode(422);
        var user = new AppUser { UserId = Guid.NewGuid(), TenantId = id, Phone = phone, WorkRole = input.WorkRole, Email = input.Email.Trim().ToLowerInvariant() };
        db.Add(user);
        Log(id, user.UserId, "Cấp tài khoản", user.WorkRole);
        return await Save(new { user.UserId, user.Email, password = AuthService.TemporaryPassword(user) });
    }

    [HttpPost("users/{id:guid}/work-role")]
    public async Task<IActionResult> ChangeWorkRole(Guid id, WorkRoleInput input)
    {
        if (!WorkRoles.Valid(input.WorkRole)) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor);
        var user = await db.Users.SingleOrDefaultAsync(u => u.UserId == id && u.Role == "Owner");
        if (user == null || user.TenantId == Actor.TenantId) return NotFound();
        if (user.WorkRole != input.WorkRole)
        {
            Log(user.TenantId, id, "Đổi vai trò", $"{user.WorkRole} → {input.WorkRole}");
            user.WorkRole = input.WorkRole;
            user.Revision++;
        }
        return await Save(new { id, user.WorkRole });
    }

    [HttpPost("users/{id:guid}/phone")]
    public async Task<IActionResult> UpdatePhone(Guid id, PhoneInput input)
    {
        var phone = OtpConfiguration.NormalizePhone(input.Phone);
        if (phone == null) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor);
        var user = await db.Users.SingleOrDefaultAsync(u => u.UserId == id && u.Role == "Owner");
        if (user == null || user.TenantId == Actor.TenantId) return NotFound();
        if (user.Phone == phone) return Ok(new { id });
        user.Phone = phone;
        user.Revision++;
        Log(user.TenantId, id, "Đổi số điện thoại nhận OTP");
        return await Save(new { id });
    }

    [HttpPost("users/{id:guid}/{operation}")]
    public async Task<IActionResult> UpdateUser(Guid id, string operation)
    {
        await using var tx = await db.BeginAdmin(Actor);
        var user = await db.Users.SingleOrDefaultAsync(u => u.UserId == id && u.Role == "Owner");
        if (user == null || user.TenantId == Actor.TenantId) return NotFound();
        if (operation == "reset")
        {
            Log(user.TenantId, id, "Cấp lại mật khẩu");
            return await Save(new { user.UserId, user.Email, password = AuthService.TemporaryPassword(user) });
        }
        if (operation is not ("block" or "unblock")) return BadRequest();
        var tenant = await LockCustomer(user.TenantId);
        if (tenant == null) return NotFound();
        if (operation == "unblock" && user.IsBlocked && await Full(tenant, false)) return StatusCode(422);
        user.IsBlocked = operation == "block";
        user.Revision++;
        Log(user.TenantId, id, user.IsBlocked ? "Khóa tài khoản" : "Mở khóa tài khoản");
        return await Save(new { id });
    }

    [HttpGet("companies/{id:guid}/data")]
    public async Task<IActionResult> Data(Guid id)
    {
        await using var tx = await db.BeginAdmin(Actor);
        if (await Customer(id) == null) return NotFound();
        await db.SetTenant(id);
        return Ok(await History.Catalog(db, id, true));
    }

    [HttpGet("companies/{id:guid}/costs")]
    public async Task<IActionResult> MonthlyCosts(Guid id, [FromQuery] DateOnly through, CancellationToken ct)
    {
        if (through == default || through.Day != 1) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor);
        if (await Customer(id) == null) return NotFound();
        await db.SetTenant(id);
        return Ok(await Costs.Read(db, id, through, ct));
    }

    [HttpGet("companies/{id:guid}/payables")]
    public async Task<IActionResult> CompanyPayables(Guid id, CancellationToken ct)
    {
        await using var tx = await db.BeginAdmin(Actor);
        if (await Customer(id) == null) return NotFound();
        await db.SetTenant(id);
        return Ok(new { today = AccessScope.Today, items = await Payables.List(db, id, includeNotes: false, ct) });
    }

    [HttpPost("companies/{id:guid}/payables/{runId:guid}")]
    public async Task<IActionResult> PayableDetail(Guid id, Guid runId, ReasonInput input)
    {
        if (input.Invalid()) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor, System.Data.IsolationLevel.RepeatableRead);
        if (await Customer(id) == null) return NotFound();
        await db.SetTenant(id);
        var item = await Payables.Single(db, id, runId, includeNotes: true);
        if (item == null) return NotFound();
        var payments = await Payables.Payments(db, id, runId);
        var reversals = await Payables.Reversals(db, id, runId);
        Log(id, runId, "Xem chi tiết công nợ", input.Reason.Trim());
        return await Save(new { today = AccessScope.Today, item, payments, reversals });
    }

    [HttpPost("companies/{id:guid}/payables/export")]
    public async Task<IActionResult> ExportPayables(Guid id, ReasonInput input)
    {
        if (input.Invalid()) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor, System.Data.IsolationLevel.RepeatableRead);
        if (await Customer(id) == null) return NotFound();
        await db.SetTenant(id);
        var items = await Payables.List(db, id, includeNotes: true);
        var payments = await Payables.Payments(db, id);
        var reversals = await Payables.Reversals(db, id);
        Log(id, id, "Yêu cầu xuất báo cáo công nợ", input.Reason.Trim());
        return await Save(new { today = AccessScope.Today, items, payments, reversals });
    }

    [HttpPost("companies/{id:guid}/vendors")]
    public async Task<IActionResult> Vendor(Guid id, VendorInput input)
    {
        if (input.Name.Any(char.IsControl) || input.Code.Any(char.IsControl)) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor);
        var tenant = await LockCustomer(id);
        if (tenant == null) return NotFound();
        await db.SetTenant(id);
        if (await Full(tenant, true)) return StatusCode(422);
        var vendor = new Vendor { VendorId = Guid.NewGuid(), TenantId = id, Name = input.Name.Trim(),
            Code = input.Code.Trim().ToUpperInvariant() };
        db.Add(vendor);
        Log(id, vendor.VendorId, "Thêm nhà thầu");
        return await Save(new { vendor.VendorId });
    }

    [HttpPost("companies/{id:guid}/vendors/{vendorId:guid}/{operation}")]
    public async Task<IActionResult> Archive(Guid id, Guid vendorId, string operation)
    {
        if (operation is not ("archive" or "restore")) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor);
        var tenant = await LockCustomer(id);
        if (tenant == null) return NotFound();
        await db.SetTenant(id);
        var vendor = await db.Vendors.FindAsync(id, vendorId);
        if (vendor == null) return NotFound();
        if (operation == "restore" && vendor.IsArchived && await Full(tenant, true)) return StatusCode(422);
        vendor.IsArchived = operation == "archive";
        Log(id, vendorId, vendor.IsArchived ? "Ngừng nhà thầu" : "Kích hoạt nhà thầu");
        return await Save(new { vendorId });
    }

    private static bool Eligible(Tenant tenant, int revision, string confirmation) =>
        tenant.PurgeAfter is DateOnly date && date <= AccessScope.Today &&
        tenant.AccessUntil is DateOnly until && until < AccessScope.Today &&
        tenant.Revision == revision && confirmation == tenant.Name;

    private OtpScope PurgeScope(Tenant tenant) =>
        new(Actor.UserId, Actor.Revision, tenant.TenantId, tenant.Revision, "purge");

    [HttpPost("companies/{id:guid}/purge-otp"), Microsoft.AspNetCore.RateLimiting.EnableRateLimiting("purge-otp")]
    public async Task<IActionResult> SendPurgeCode(Guid id, PurgeSendInput input, CancellationToken token)
    {
        await using var tx = await db.BeginAdmin(Actor);
        var tenant = await Customer(id);
        if (tenant == null) return NotFound();
        if (!Eligible(tenant, input.Revision, input.Confirmation)) return Conflict();
        var user = await db.Users.SingleAsync(u => u.UserId == Actor.UserId);
        await tx.CommitAsync(token);
        var result = await otp.Send(user, PurgeScope(tenant), input.Channel, token);
        if (result.RetryAfter > 0) Response.Headers.RetryAfter = result.RetryAfter.ToString();
        return result.Challenge == null ? StatusCode(result.Status) : Accepted(result.Challenge);
    }

    [HttpPost("companies/{id:guid}/purge"), Microsoft.AspNetCore.RateLimiting.EnableRateLimiting("purge")]
    public async Task<IActionResult> Purge(Guid id, PurgeInput input)
    {
        await using var tx = await db.BeginAdmin(Actor);
        var tenant = await LockCustomer(id);
        if (tenant == null) return NotFound();
        if (!Eligible(tenant, input.Revision, input.Confirmation)) return Conflict();
        var user = await db.Users.SingleAsync(u => u.UserId == Actor.UserId);
        if (!await otp.Verify(user, PurgeScope(tenant), input.ChallengeId, input.Code)) return Forbid();
        await db.SetTenant(id);
        var approved = await db.Database.SqlQuery<bool>(
            $"SELECT public.purge_expired_company({id}, {input.Revision}) AS \"Value\"").SingleAsync();
        if (!approved) return Conflict();
        Log(id, id, "Duyệt xóa sau thời hạn lưu trữ");
        return await Save(new { id });
    }

    [HttpPost("companies/{id:guid}/compare/{before:guid}/{after:guid}/{operation?}")]
    public async Task<IActionResult> Compare(Guid id, Guid before, Guid after, ReasonInput input,
        [FromRoute] string? operation = null)
    {
        if (operation is not (null or "export")) return NotFound();
        if (input.Invalid()) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor);
        if (await Customer(id) == null) return NotFound();
        await db.SetTenant(id);
        object? result;
        if (operation == "export")
        {
            if (!await History.IsPair(db, id, before, after)) return NotFound();
            result = new { allowed = true };
        }
        else
        {
            result = await History.Comparison(db, id, before, after);
            if (result == null) return NotFound();
        }
        var action = operation == "export" ? "Yêu cầu xuất so sánh" : "Xem so sánh";
        Log(id, before, action + " · phiên trước", input.Reason.Trim());
        Log(id, after, action + " · phiên sau", input.Reason.Trim());
        return await Save(result);
    }

    [HttpPost("companies/{id:guid}/runs/{runId:guid}")]
    public async Task<IActionResult> Detail(Guid id, Guid runId, ReasonInput input,
        [FromQuery] bool includeContract = false)
    {
        if (input.Invalid()) return BadRequest();
        await using var tx = await db.BeginAdmin(Actor, System.Data.IsolationLevel.RepeatableRead);
        if (await Customer(id) == null) return NotFound();
        await db.SetTenant(id);
        var detail = await History.Detail(db, id, runId, includeContract);
        if (detail == null) return NotFound();
        Log(id, runId, "Xem chi tiết đối soát", input.Reason.Trim());
        return await Save(detail);
    }
}
