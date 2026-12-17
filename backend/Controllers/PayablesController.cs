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
[Route("api/v1/payables")]
public sealed class PayablesController(VendorCheckDbContext db) : ControllerBase
{
    private Account Actor => AuthController.Current(User);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public record DueDateInput([Required] DateOnly DueDate, [MaxLength(300)] string? Note = null);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public record PaymentInput(
        [Required, MaxLength(22)] string Amount,
        [Required, MaxLength(80)] string Reference,
        [Required] int? ExpectedSequence,
        DateOnly? PaidDate = null,
        [MaxLength(300)] string? Note = null);

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] bool includePayments = false, CancellationToken ct = default)
    {
        var tenant = Actor.TenantId;
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        await db.SetTenant(tenant);
        var items = await Payables.List(db, tenant, includeNotes: true, ct);
        var payments = includePayments ? await Payables.Payments(db, tenant, null, ct) : null;
        return Ok(new { today = AccessScope.Today, items, payments });
    }

    [HttpGet("{runId:guid}")]
    public async Task<IActionResult> Get(Guid runId, CancellationToken ct = default)
    {
        var tenant = Actor.TenantId;
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        await db.SetTenant(tenant);
        var item = await Payables.Single(db, tenant, runId, includeNotes: true, ct);
        if (item == null) return NotFound();
        var payments = await Payables.Payments(db, tenant, runId, ct);
        return Ok(new { today = AccessScope.Today, item, payments });
    }

    [HttpPost("{runId:guid}/due-date")]
    public async Task<IActionResult> SetDueDate(Guid runId, DueDateInput input)
    {
        var actor = Actor;
        if (!WorkRoles.CanManagePayable(actor.WorkRole)) return Forbid();
        if (!Payables.ValidDate(input.DueDate) || input.Note?.Any(char.IsControl) == true) return BadRequest();
        var note = input.Note?.Trim();
        if (string.IsNullOrEmpty(note)) note = null;

        var tenant = actor.TenantId;
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(tenant);
        var run = await db.ReconciliationRuns.FindAsync(tenant, runId);
        if (run == null) return NotFound();
        if (await db.LockVendor(tenant, run.VendorId, includeArchived: true) == null) return NotFound();

        var payable = await db.VendorPayables.FindAsync(tenant, runId);
        if (payable == null) return NotFound();
        if (payable.PaidAt != null || payable.PaidAmount >= payable.TotalAmount)
            return Conflict(new { code = "already_paid" });

        payable.DueDate = input.DueDate;
        payable.DueDateNote = note;
        payable.DueDateByEmail = actor.Email;
        payable.DueDateUpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new
        {
            runId,
            dueDate = payable.DueDate,
            dueDateNote = payable.DueDateNote,
            dueDateByEmail = payable.DueDateByEmail,
            dueDateUpdatedAt = payable.DueDateUpdatedAt
        });
    }

    [HttpPost("{runId:guid}/payments")]
    public async Task<IActionResult> AddPayment(Guid runId, PaymentInput input)
    {
        var actor = Actor;
        if (!WorkRoles.CanPay(actor.WorkRole)) return Forbid();
        var reference = input.Reference.Trim();
        var note = input.Note?.Trim();
        if (string.IsNullOrEmpty(note)) note = null;
        if (input.ExpectedSequence is not int expectedSeq || expectedSeq < 0 || string.IsNullOrEmpty(reference) ||
            input.Reference.Any(char.IsControl) || input.Note?.Any(char.IsControl) == true)
            return BadRequest();
        if (!decimal.TryParse(input.Amount, NumberStyles.None, CultureInfo.InvariantCulture, out var value)
            || value <= 0 || input.Amount.Any(c => !char.IsAsciiDigit(c)))
            return BadRequest();
        var today = AccessScope.Today;
        var paidDate = input.PaidDate ?? today;
        if (!Payables.ValidDate(paidDate)) return BadRequest();
        if (paidDate > today) return BadRequest(new { code = "future_paid_date" });

        var tenant = actor.TenantId;
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(tenant);
        var run = await db.ReconciliationRuns.FindAsync(tenant, runId);
        if (run == null) return NotFound();
        if (await db.LockVendor(tenant, run.VendorId, includeArchived: true) == null) return NotFound();

        var payable = await db.VendorPayables.FindAsync(tenant, runId);
        if (payable == null) return NotFound();
        if (payable.PaidAt != null || payable.PaidAmount >= payable.TotalAmount)
            return Conflict(new { code = "already_paid" });

        var (currentSeq, conflict) = await Payables.CheckPayment(db, payable, expectedSeq, reference);
        if (conflict != null) return Conflict(new { code = conflict, currentSequence = currentSeq });

        var remaining = payable.TotalAmount - payable.PaidAmount;
        if (value > remaining)
            return BadRequest(new { code = "overpay", remaining = Payables.Format(remaining) });

        var nextSeq = currentSeq + 1;
        db.Add(Payables.Entry(actor, runId, nextSeq, value, paidDate, reference, note));
        payable.PaidAmount += value;
        var fullyPaid = payable.PaidAmount == payable.TotalAmount;
        if (fullyPaid)
        {
            payable.PaidAt = DateTimeOffset.UtcNow;
            var lastEvent = await db.ApprovalEvents.AsNoTracking()
                .Where(e => e.TenantId == tenant && e.RunId == runId)
                .OrderByDescending(e => e.Step)
                .FirstOrDefaultAsync();
            if (lastEvent == null || lastEvent.State != "Approved" || lastEvent.Step != 2)
                return Conflict(new { code = "invalid_state" });
            db.Add(Approvals.Entry(actor, runId, lastEvent.Step + 1, "Paid", payable.TotalAmount, note, reference));
        }

        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new
        {
            runId,
            sequence = nextSeq,
            paidAmount = Payables.Format(payable.PaidAmount),
            remainingAmount = Payables.Format(payable.TotalAmount - payable.PaidAmount),
            status = Payables.StatusOf(payable.TotalAmount, payable.PaidAmount),
            state = fullyPaid ? "Paid" : "Approved"
        });
    }
}
