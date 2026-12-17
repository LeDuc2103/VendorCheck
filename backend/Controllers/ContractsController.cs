using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Controllers;

[ApiController, RequestSizeLimit(4096)]
public sealed class ContractsController(VendorCheckDbContext db) : ControllerBase
{
    public record Terms([Required, MaxLength(80)] string Code, DateOnly StartMonth, DateOnly EndMonth,
        long RegularRate, long OtRate, long HolidayRate, long NightRate);
    public record Change(Terms? Terms, Guid? Replaces = null, bool Archive = false);

    [HttpPost("api/v1/contracts/{vendorId:guid}"), Authorize(Roles = "Owner")]
    public Task<IActionResult> Owner(Guid vendorId, Change change) => Apply(null, vendorId, change);

    [HttpPost("api/v1/admin/companies/{id:guid}/contracts/{vendorId:guid}"), Authorize(Policy = "Console")]
    public Task<IActionResult> Admin(Guid id, Guid vendorId, Change change) => Apply(id, vendorId, change);

    private async Task<IActionResult> Apply(Guid? company, Guid vendorId, Change change)
    {
        if (company == null && AuthController.Current(User).WorkRole != "Owner") return Forbid();
        var terms = change.Terms;
        if (change.Archive ? change.Replaces == null || terms != null : terms == null) return BadRequest();
        if (terms != null && (terms.Code.Any(char.IsControl) || terms.StartMonth == default ||
            terms.StartMonth.Day != 1 || terms.EndMonth.Day != 1 || terms.EndMonth < terms.StartMonth ||
            new[] { terms.RegularRate, terms.OtRate, terms.HolidayRate, terms.NightRate }
                .Any(r => r is < 1 or > 999_999_999_999))) return BadRequest();

        var actor = AuthController.Current(User);
        var id = company ?? actor.TenantId;
        await using var tx = company == null ? await db.Database.BeginTransactionAsync() : await db.BeginAdmin(actor);
        if (company != null && (id == actor.TenantId || !await db.Tenants.AnyAsync(t => t.TenantId == id)))
            return NotFound();
        await db.SetTenant(id);
        if (await db.LockVendor(id, vendorId) == null) return NotFound();

        if (change.Replaces is Guid previous)
        {
            var prior = await db.VendorContracts.FindAsync(id, vendorId, previous);
            if (prior == null) return NotFound();
            if (prior.IsArchived) return Conflict();
            // Never rewrite the terms of a saved reconciliation.
            prior.IsArchived = true;
            await db.SaveChangesAsync();
        }
        var contractId = change.Replaces ?? Guid.Empty;
        if (terms != null)
        {
            contractId = Guid.NewGuid();
            db.Add(new VendorContract
            {
                TenantId = id, VendorId = vendorId, ContractId = contractId, Code = terms.Code.Trim(),
                StartMonth = terms.StartMonth, EndMonth = terms.EndMonth, RegularRate = terms.RegularRate,
                OtRate = terms.OtRate, HolidayRate = terms.HolidayRate, NightRate = terms.NightRate
            });
        }
        if (company != null)
            db.AdminEvents.Add(new AdminEvent { ActorId = actor.UserId, TenantId = id, TargetId = contractId,
                Action = change.Archive ? "Ngừng hợp đồng" : change.Replaces == null ? "Thêm hợp đồng" : "Thay đơn giá hợp đồng" });
        try
        {
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Ok(new { contractId });
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.ExclusionViolation or PostgresErrorCodes.UniqueViolation })
        {
            return Conflict();
        }
    }
}
