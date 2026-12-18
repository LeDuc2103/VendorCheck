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

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public record RequestReversalInput(
        [Required] int? TargetSequence,
        [Required, MaxLength(300)] string Reason);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public record DecideReversalInput(
        [Required] string Action,
        [MaxLength(300)] string? Note = null);

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] bool includePayments = false, CancellationToken ct = default)
    {
        var tenant = Actor.TenantId;
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        await db.SetTenant(tenant);
        var items = await Payables.List(db, tenant, includeNotes: true, ct);
        var payments = includePayments ? await Payables.Payments(db, tenant, null, ct) : null;
        var reversals = includePayments ? await Payables.Reversals(db, tenant, null, ct) : null;
        return Ok(new { today = AccessScope.Today, items, payments, reversals });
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
        var reversals = await Payables.Reversals(db, tenant, runId, ct);
        return Ok(new { today = AccessScope.Today, item, payments, reversals });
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
        // Insert payment row before updating PaidAmount so the ledger-sum trigger validates atomically.
        await db.SaveChangesAsync();

        payable.PaidAmount += value;
        var fullyPaid = payable.PaidAmount == payable.TotalAmount;
        if (fullyPaid)
        {
            payable.PaidAt = DateTimeOffset.UtcNow;
            var lastEvent = await db.ApprovalEvents.AsNoTracking()
                .Where(e => e.TenantId == tenant && e.RunId == runId)
                .OrderByDescending(e => e.Step)
                .FirstOrDefaultAsync();
            if (lastEvent == null || lastEvent.State != "Approved")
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

    [HttpPost("{runId:guid}/reversals")]
    public async Task<IActionResult> RequestReversal(Guid runId, RequestReversalInput input)
    {
        var actor = Actor;
        if (!WorkRoles.CanPay(actor.WorkRole)) return Forbid();
        var reason = input.Reason.Trim();
        if (input.TargetSequence is not int targetSeq || targetSeq < 1 ||
            reason.EnumerateRunes().Count() < 5 || input.Reason.Any(char.IsControl))
            return BadRequest(new { code = "reason_required" });

        var tenant = actor.TenantId;
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(tenant);
        var run = await db.ReconciliationRuns.FindAsync(tenant, runId);
        if (run == null) return NotFound();
        if (await db.LockVendor(tenant, run.VendorId, includeArchived: true) == null) return NotFound();

        var payable = await db.VendorPayables.FindAsync(tenant, runId);
        if (payable == null) return NotFound();

        if (await db.VendorPaymentReversals.AnyAsync(r =>
            r.TenantId == tenant && r.RunId == runId && r.Status == "Pending"))
            return Conflict(new { code = "pending_reversal" });

        var target = await db.VendorPayments.AsNoTracking()
            .SingleOrDefaultAsync(p => p.TenantId == tenant && p.RunId == runId && p.Sequence == targetSeq);
        if (target == null) return NotFound();
        if (target.Kind != "Payment") return BadRequest(new { code = "not_reversible" });

        if (await db.VendorPayments.AnyAsync(p =>
            p.TenantId == tenant && p.RunId == runId && p.Kind == "Reversal" && p.ReversesSequence == targetSeq))
            return Conflict(new { code = "already_reversed" });

        var req = new VendorPaymentReversal
        {
            TenantId = tenant,
            ReversalId = Guid.NewGuid(),
            RunId = runId,
            TargetSequence = targetSeq,
            Amount = target.Amount,
            TargetReference = target.Reference,
            Status = "Pending",
            Reason = reason,
            RequestedById = actor.UserId,
            RequestedByEmail = actor.Email,
            RequestedByRole = actor.WorkRole
        };
        db.Add(req);
        await db.SaveChangesAsync();
        await tx.CommitAsync();

        return Ok(new PaymentReversalDto(
            req.ReversalId, req.RunId, req.TargetSequence, Payables.Format(req.Amount), req.TargetReference,
            req.Status, req.Reason, req.RequestedById, req.RequestedByEmail, req.RequestedByRole,
            req.CreatedAt, null, null, null, null, null, null, target.ActorId));
    }

    [HttpPost("{runId:guid}/reversals/{reversalId:guid}/decide")]
    public async Task<IActionResult> DecideReversal(Guid runId, Guid reversalId, DecideReversalInput input)
    {
        var actor = Actor;
        var note = input.Note?.Trim();
        if (string.IsNullOrEmpty(note)) note = null;
        if (input.Note?.Any(char.IsControl) == true || input.Action is not ("approve" or "reject" or "cancel"))
            return BadRequest();

        var tenant = actor.TenantId;
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(tenant);
        var run = await db.ReconciliationRuns.FindAsync(tenant, runId);
        if (run == null) return NotFound();
        if (await db.LockVendor(tenant, run.VendorId, includeArchived: true) == null) return NotFound();

        var payable = await db.VendorPayables.FindAsync(tenant, runId);
        if (payable == null) return NotFound();

        var req = await db.VendorPaymentReversals
            .SingleOrDefaultAsync(r => r.TenantId == tenant && r.ReversalId == reversalId && r.RunId == runId);
        if (req == null) return NotFound();
        if (req.Status != "Pending") return Conflict(new { code = "already_resolved" });

        var target = await db.VendorPayments.AsNoTracking()
            .SingleOrDefaultAsync(p => p.TenantId == tenant && p.RunId == runId && p.Sequence == req.TargetSequence);
        if (target == null || target.Kind != "Payment" || target.Amount != req.Amount || target.Reference != req.TargetReference)
            return Conflict(new { code = "not_reversible" });

        var now = DateTimeOffset.UtcNow;
        if (input.Action == "cancel")
        {
            if (actor.UserId != req.RequestedById) return Forbid();
            req.Status = "Cancelled";
            req.ResolvedById = actor.UserId;
            req.ResolvedByEmail = actor.Email;
            req.ResolvedByRole = actor.WorkRole;
            req.DecisionNote = note;
            req.ResolvedAt = now;
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Ok(new { reversalId, status = req.Status });
        }

        // Separation of duties: approver must have approval role and differ from both requester and original recorder.
        if (!WorkRoles.CanApprove(actor.WorkRole) || actor.UserId == req.RequestedById || actor.UserId == target.ActorId)
            return Forbid();

        if (input.Action == "reject")
        {
            if (note == null || note.EnumerateRunes().Count() < 5)
                return BadRequest(new { code = "reason_required" });
            req.Status = "Rejected";
            req.ResolvedById = actor.UserId;
            req.ResolvedByEmail = actor.Email;
            req.ResolvedByRole = actor.WorkRole;
            req.DecisionNote = note;
            req.ResolvedAt = now;
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Ok(new { reversalId, status = req.Status });
        }

        // Approve reversal: append negative reversal entry, update PaidAmount, reopen Paid payable if needed.
        if (await db.VendorPayments.AnyAsync(p =>
            p.TenantId == tenant && p.RunId == runId && p.Kind == "Reversal" && p.ReversesSequence == target.Sequence))
            return Conflict(new { code = "already_reversed" });

        var maxSeq = await db.VendorPayments
            .Where(p => p.TenantId == tenant && p.RunId == runId)
            .MaxAsync(p => (int?)p.Sequence) ?? 0;
        var revSeq = maxSeq + 1;
        var ledgerNote = Payables.TrimNote(note == null
            ? $"Đảo đợt #{target.Sequence}: {req.Reason}"
            : $"Đảo đợt #{target.Sequence}: {req.Reason} · Duyệt: {note}");

        db.Add(Payables.ReversalEntry(actor, runId, revSeq, target.Sequence, target.Amount, AccessScope.Today, target.Reference, ledgerNote));
        await db.SaveChangesAsync();

        var wasPaid = payable.PaidAt != null || payable.PaidAmount >= payable.TotalAmount;
        payable.PaidAmount -= target.Amount;
        payable.PaidAt = null;

        req.Status = "Approved";
        req.ResolvedById = actor.UserId;
        req.ResolvedByEmail = actor.Email;
        req.ResolvedByRole = actor.WorkRole;
        req.DecisionNote = note;
        req.ReversalSequence = revSeq;
        req.ResolvedAt = now;

        if (wasPaid)
        {
            var lastEvent = await db.ApprovalEvents.AsNoTracking()
                .Where(e => e.TenantId == tenant && e.RunId == runId)
                .OrderByDescending(e => e.Step)
                .FirstOrDefaultAsync();
            if (lastEvent == null || lastEvent.State != "Paid")
                return Conflict(new { code = "invalid_state" });
            var reopenNote = Payables.TrimNote($"Mở lại công nợ sau duyệt đảo đợt #{target.Sequence} ({target.Reference}): {req.Reason}");
            db.Add(Approvals.Entry(actor, runId, lastEvent.Step + 1, "Approved", payable.TotalAmount, reopenNote));
        }

        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(new
        {
            reversalId,
            status = req.Status,
            reversalSequence = revSeq,
            paidAmount = Payables.Format(payable.PaidAmount),
            remainingAmount = Payables.Format(payable.TotalAmount - payable.PaidAmount),
            payableStatus = Payables.StatusOf(payable.TotalAmount, payable.PaidAmount),
            state = "Approved"
        });
    }
}
