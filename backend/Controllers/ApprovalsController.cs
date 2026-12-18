using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;
using VendorCheck.Api.Services;

namespace VendorCheck.Api.Controllers;

[ApiController, Authorize(Roles = "Owner"), RequestSizeLimit(4096)]
[Route("api/v1/reconciliations/{id:guid}/approval")]
public sealed class ApprovalsController(VendorCheckDbContext db) : ControllerBase
{
    private Account Actor => AuthController.Current(User);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public record Decision([Required] string Action, [Required] string From,
        [MaxLength(22)] string? Amount = null, [MaxLength(300)] string? Note = null,
        [MaxLength(80)] string? Reference = null, DateOnly? DueDate = null, int? ExpectedSequence = null);

    [HttpGet]
    public async Task<IActionResult> Get(Guid id)
    {
        var tenant = Actor.TenantId;
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead);
        await db.SetTenant(tenant);
        var run = await db.ReconciliationRuns.FindAsync(tenant, id);
        if (run == null) return NotFound();
        var latest = id == await Approvals.Latest(db, tenant, run.VendorId, run.Month);
        var events = await Approvals.Timeline(db, tenant, id);
        var basis = await Approvals.Basis(db, run);
        var payable = await Payables.Single(db, tenant, id, includeNotes: true);
        var payments = payable == null ? [] : await Payables.Payments(db, tenant, id);
        var reversals = payable == null ? [] : await Payables.Reversals(db, tenant, id);
        return Ok(new { latest, events, basis, payable, payments, reversals, today = AccessScope.Today });
    }

    [HttpPost]
    public async Task<IActionResult> Decide(Guid id, Decision input)
    {
        var actor = Actor;
        var tenant = actor.TenantId;
        var note = input.Note?.Trim();
        if (string.IsNullOrEmpty(note)) note = null;
        var reference = input.Reference?.Trim();
        if (input.Note?.Any(char.IsControl) == true || input.Reference?.Any(char.IsControl) == true ||
            input.Amount != null && input.Action != "confirm" ||
            (input.Reference != null || input.ExpectedSequence != null) && input.Action != "pay" ||
            input.DueDate != null && (input.Action != "approve" || !Payables.ValidDate(input.DueDate.Value)))
            return BadRequest();
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(tenant);
        var run = await db.ReconciliationRuns.FindAsync(tenant, id);
        if (run == null) return NotFound();
        // Serialize against both a second decision and a simultaneous upload for this vendor.
        if (await db.LockVendor(tenant, run.VendorId, includeArchived: true) == null) return NotFound();
        if (id != await Approvals.Latest(db, tenant, run.VendorId, run.Month)) return Conflict();
        var events = await db.ApprovalEvents.AsNoTracking().Where(e => e.TenantId == tenant && e.RunId == id)
            .OrderBy(e => e.Step).ToArrayAsync();
        var last = events.LastOrDefault();
        if (last == null || input.From != last.State) return Conflict();

        string next;
        decimal? amount = last.Amount;
        switch (input.Action)
        {
            case "confirm":
                if (!WorkRoles.CanPrepare(actor.WorkRole)) return Forbid();
                if (last.State != "Pending") return Conflict();
                if (!decimal.TryParse(input.Amount, NumberStyles.None, CultureInfo.InvariantCulture, out var value)
                    || value <= 0 || input.Amount!.Any(c => !char.IsAsciiDigit(c))) return BadRequest();
                var basis = await Approvals.Basis(db, run);
                if ((basis.Warnings.Length > 0 || basis.Expected != value.ToString("0", CultureInfo.InvariantCulture))
                    && note is not { Length: >= 5 }) return BadRequest(new { code = "explain" });
                amount = value;
                next = "Confirmed";
                break;
            case "return":
                if (!WorkRoles.CanApprove(actor.WorkRole)) return Forbid();
                if (last.State is not ("Pending" or "Confirmed")) return Conflict();
                if (note is not { Length: >= 5 }) return BadRequest();
                amount = null;
                next = "Returned";
                break;
            case "approve":
                if (!WorkRoles.CanApprove(actor.WorkRole) || events.Any(e =>
                    (e.State is "Pending" or "Confirmed") && e.ActorId == actor.UserId)) return Forbid();
                if (last.State != "Confirmed" || last.Amount is not decimal approvedAmount) return Conflict();
                db.Add(Payables.CreateOnApprove(tenant, id, approvedAmount, input.DueDate, actor, DateTimeOffset.UtcNow));
                next = "Approved";
                break;
            case "pay":
                if (!WorkRoles.CanPay(actor.WorkRole)) return Forbid();
                if (last.State != "Approved") return Conflict();
                if (string.IsNullOrEmpty(reference) || input.ExpectedSequence < 0) return BadRequest();
                var payable = await db.VendorPayables.FindAsync(tenant, id);
                if (payable == null || payable.PaidAt != null || payable.PaidAmount >= payable.TotalAmount)
                    return Conflict();
                // Legacy clients can only settle a payable with no prior payments.
                var (currentSeq, conflict) = await Payables.CheckPayment(db, payable, input.ExpectedSequence ?? 0, reference);
                if (conflict != null) return Conflict(new { code = conflict, currentSequence = currentSeq });
                var remaining = payable.TotalAmount - payable.PaidAmount;
                db.Add(Payables.Entry(actor, id, currentSeq + 1, remaining, AccessScope.Today, reference, note));
                await db.SaveChangesAsync();
                payable.PaidAmount = payable.TotalAmount;
                payable.PaidAt = DateTimeOffset.UtcNow;
                amount = payable.TotalAmount;
                next = "Paid";
                break;
            default:
                return BadRequest();
        }
        db.Add(Approvals.Entry(actor, id, last.Step + 1, next, amount, note, reference));
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new { state = next });
    }
}
