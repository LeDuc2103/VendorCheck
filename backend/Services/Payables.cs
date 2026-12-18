using System.Globalization;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;

namespace VendorCheck.Api.Services;

public sealed record PayableSummary(
    Guid RunId, Guid VendorId, string Vendor, string Code, bool VendorArchived,
    DateOnly Month, int Version, string TotalAmount, string PaidAmount, string RemainingAmount,
    int PaymentCount, int LedgerCount, int ReversalCount, bool HasPendingReversal,
    DateOnly? DueDate, string? DueDateNote, string? DueDateByEmail,
    DateTimeOffset? DueDateUpdatedAt, DateTimeOffset ApprovedAt, DateTimeOffset? PaidAt,
    DateOnly? LastPaidDate, string Status);

public sealed record PaymentTranche(
    Guid RunId, int Sequence, string Kind, int? ReversesSequence, int? ReversedBySequence,
    string Amount, DateOnly PaidDate, string Reference,
    string? Note, Guid ActorId, string ActorEmail, string WorkRole, DateTimeOffset CreatedAt,
    string? RequestedByEmail = null, string? RequestedByRole = null, string? ReversalReason = null,
    string? ReversalDecisionNote = null);

public sealed record PaymentReversalDto(
    Guid ReversalId, Guid RunId, int TargetSequence, string Amount, string TargetReference,
    string Status, string Reason, Guid RequestedById, string RequestedByEmail, string RequestedByRole,
    DateTimeOffset CreatedAt, Guid? ResolvedById, string? ResolvedByEmail, string? ResolvedByRole,
    string? DecisionNote, int? ReversalSequence, DateTimeOffset? ResolvedAt, Guid OriginalActorId);

public static class Payables
{
    public static string Format(decimal value) => value.ToString("0", CultureInfo.InvariantCulture);

    public static string StatusOf(decimal total, decimal paid) =>
        paid <= 0 ? "Unpaid" : paid >= total ? "Paid" : "Partial";

    public static bool ValidDate(DateOnly date) => date.Year is >= 2000 and <= 9998;

    public static VendorPayable CreateOnApprove(Guid tenantId, Guid runId, decimal amount,
        DateOnly? dueDate, Account actor, DateTimeOffset now) => new()
    {
        TenantId = tenantId,
        RunId = runId,
        TotalAmount = amount,
        PaidAmount = 0m,
        DueDate = dueDate,
        DueDateByEmail = dueDate.HasValue ? actor.Email : null,
        DueDateUpdatedAt = dueDate.HasValue ? now : null,
        ApprovedAt = now,
        PaidAt = null
    };

    public static Task<PayableSummary[]> List(VendorCheckDbContext db, Guid tenantId,
        bool includeNotes, CancellationToken ct = default) =>
        Summaries(db, tenantId, null, includeNotes, ct);

    public static async Task<PayableSummary?> Single(VendorCheckDbContext db, Guid tenantId,
        Guid runId, bool includeNotes, CancellationToken ct = default) =>
        (await Summaries(db, tenantId, runId, includeNotes, ct)).SingleOrDefault();

    private static async Task<PayableSummary[]> Summaries(VendorCheckDbContext db, Guid tenantId, Guid? runId,
        bool includeNotes, CancellationToken ct = default)
    {
        var payables = db.VendorPayables.AsNoTracking().Where(p => p.TenantId == tenantId);
        if (runId.HasValue) payables = payables.Where(p => p.RunId == runId.Value);
        var rows = await (
            from p in payables
            join r in db.ReconciliationRuns.AsNoTracking()
                on new { p.TenantId, p.RunId } equals new { r.TenantId, r.RunId }
            join v in db.Vendors.AsNoTracking()
                on new { r.TenantId, r.VendorId } equals new { v.TenantId, v.VendorId }
            orderby r.Month descending, v.Code, r.Version descending
            select new
            {
                p.RunId, r.VendorId, Vendor = v.Name, v.Code, v.IsArchived,
                r.Month, r.Version, p.TotalAmount, p.PaidAmount,
                p.DueDate, p.DueDateNote, p.DueDateByEmail, p.DueDateUpdatedAt,
                p.ApprovedAt, p.PaidAt,
                LedgerCount = db.VendorPayments.Count(x => x.TenantId == p.TenantId && x.RunId == p.RunId),
                ReversalCount = db.VendorPayments.Count(x => x.TenantId == p.TenantId && x.RunId == p.RunId && x.Kind == "Reversal"),
                HasPendingReversal = db.VendorPaymentReversals.Any(x => x.TenantId == p.TenantId && x.RunId == p.RunId && x.Status == "Pending"),
                LastPaidDate = db.VendorPayments
                    .Where(x => x.TenantId == p.TenantId && x.RunId == p.RunId && x.Kind == "Payment"
                        && !db.VendorPayments.Any(rv => rv.TenantId == x.TenantId && rv.RunId == x.RunId
                            && rv.Kind == "Reversal" && rv.ReversesSequence == x.Sequence))
                    .Max(x => (DateOnly?)x.PaidDate)
            }).ToArrayAsync(ct);

        return rows.Select(x =>
        {
            var activePayments = Math.Max(0, x.LedgerCount - (2 * x.ReversalCount));
            return new PayableSummary(
                x.RunId, x.VendorId, x.Vendor, x.Code, x.IsArchived,
                x.Month, x.Version, Format(x.TotalAmount), Format(x.PaidAmount), Format(x.TotalAmount - x.PaidAmount),
                activePayments, x.LedgerCount, x.ReversalCount, x.HasPendingReversal,
                x.DueDate,
                includeNotes ? x.DueDateNote : null,
                includeNotes ? x.DueDateByEmail : null,
                includeNotes ? x.DueDateUpdatedAt : null,
                x.ApprovedAt, x.PaidAt, x.LastPaidDate,
                StatusOf(x.TotalAmount, x.PaidAmount));
        }).ToArray();
    }

    public static async Task<PaymentTranche[]> Payments(VendorCheckDbContext db, Guid tenantId,
        Guid? runId = null, CancellationToken ct = default)
    {
        var query = db.VendorPayments.AsNoTracking().Where(p => p.TenantId == tenantId);
        var revQuery = db.VendorPaymentReversals.AsNoTracking()
            .Where(r => r.TenantId == tenantId && r.Status == "Approved" && r.ReversalSequence != null);
        if (runId.HasValue)
        {
            query = query.Where(p => p.RunId == runId.Value);
            revQuery = revQuery.Where(r => r.RunId == runId.Value);
        }
        var rows = await query.OrderBy(p => p.RunId).ThenBy(p => p.Sequence).ToArrayAsync(ct);
        var approvedRevs = await revQuery.ToArrayAsync(ct);

        var reversedBy = rows
            .Where(p => p.Kind == "Reversal" && p.ReversesSequence.HasValue)
            .ToDictionary(p => (p.RunId, p.ReversesSequence!.Value), p => p.Sequence);
        var revMeta = approvedRevs
            .ToDictionary(r => (r.RunId, r.ReversalSequence!.Value));

        return rows.Select(p =>
        {
            int? reversedSeq = p.Kind == "Payment" && reversedBy.TryGetValue((p.RunId, p.Sequence), out var by) ? by : null;
            revMeta.TryGetValue((p.RunId, p.Sequence), out var meta);
            return new PaymentTranche(
                p.RunId, p.Sequence, p.Kind, p.ReversesSequence, reversedSeq,
                Format(p.Amount), p.PaidDate, p.Reference,
                p.Note, p.ActorId, p.ActorEmail, p.WorkRole, p.CreatedAt,
                meta?.RequestedByEmail, meta?.RequestedByRole, meta?.Reason, meta?.DecisionNote);
        }).ToArray();
    }

    public static async Task<PaymentReversalDto[]> Reversals(VendorCheckDbContext db, Guid tenantId,
        Guid? runId = null, CancellationToken ct = default)
    {
        var query =
            from r in db.VendorPaymentReversals.AsNoTracking()
            join p in db.VendorPayments.AsNoTracking()
                on new { r.TenantId, r.RunId, Sequence = r.TargetSequence }
                equals new { p.TenantId, p.RunId, p.Sequence }
            where r.TenantId == tenantId
            select new { r, OriginalActorId = p.ActorId };
        if (runId.HasValue) query = query.Where(x => x.r.RunId == runId.Value);

        var rows = await query
            .OrderByDescending(x => x.r.Status == "Pending")
            .ThenByDescending(x => x.r.CreatedAt)
            .ToArrayAsync(ct);

        return rows.Select(x => new PaymentReversalDto(
            x.r.ReversalId, x.r.RunId, x.r.TargetSequence, Format(x.r.Amount), x.r.TargetReference,
            x.r.Status, x.r.Reason, x.r.RequestedById, x.r.RequestedByEmail, x.r.RequestedByRole,
            x.r.CreatedAt, x.r.ResolvedById, x.r.ResolvedByEmail, x.r.ResolvedByRole,
            x.r.DecisionNote, x.r.ReversalSequence, x.r.ResolvedAt, x.OriginalActorId)).ToArray();
    }

    // Both payment routes hold the vendor lock until commit. Tranches are append-only, numbered from 1.
    public static async Task<(int CurrentSequence, string? Conflict)> CheckPayment(
        VendorCheckDbContext db, VendorPayable payable, int expectedSequence, string reference)
    {
        var entries = await db.VendorPayments.AsNoTracking()
            .Where(p => p.TenantId == payable.TenantId && p.RunId == payable.RunId)
            .Select(p => new { p.Sequence, p.Kind, p.ReversesSequence, p.Reference })
            .ToArrayAsync();
        var currentSeq = entries.Length;

        if (await db.VendorPaymentReversals.AnyAsync(r =>
            r.TenantId == payable.TenantId && r.RunId == payable.RunId && r.Status == "Pending"))
            return (currentSeq, "pending_reversal");

        if (currentSeq != expectedSequence) return (currentSeq, "stale_sequence");

        var reversed = entries
            .Where(e => e.Kind == "Reversal" && e.ReversesSequence.HasValue)
            .Select(e => e.ReversesSequence!.Value)
            .ToHashSet();

        var key = reference.Trim().Normalize();
        if (entries.Any(e => e.Kind == "Payment" && !reversed.Contains(e.Sequence) &&
            string.Equals(e.Reference.Trim().Normalize(), key, StringComparison.OrdinalIgnoreCase)))
            return (currentSeq, "duplicate_reference");
        return (currentSeq, null);
    }

    public static VendorPayment Entry(Account actor, Guid runId, int sequence, decimal amount,
        DateOnly paidDate, string reference, string? note) => new()
    {
        TenantId = actor.TenantId,
        RunId = runId,
        Sequence = sequence,
        Kind = "Payment",
        ReversesSequence = null,
        Amount = amount,
        PaidDate = paidDate,
        Reference = reference,
        Note = note,
        ActorId = actor.UserId,
        ActorEmail = actor.Email,
        WorkRole = actor.WorkRole
    };

    public static VendorPayment ReversalEntry(Account approver, Guid runId, int sequence, int targetSequence,
        decimal originalAmount, DateOnly date, string targetReference, string? note) => new()
    {
        TenantId = approver.TenantId,
        RunId = runId,
        Sequence = sequence,
        Kind = "Reversal",
        ReversesSequence = targetSequence,
        Amount = -originalAmount,
        PaidDate = date,
        Reference = targetReference,
        Note = note,
        ActorId = approver.UserId,
        ActorEmail = approver.Email,
        WorkRole = approver.WorkRole
    };

    public static string TrimNote(string value)
    {
        if (value.Length <= 300) return value;
        var end = char.IsHighSurrogate(value[296]) ? 296 : 297;
        return value[..end] + "...";
    }
}
