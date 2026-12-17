using System.Globalization;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;

namespace VendorCheck.Api.Services;

public sealed record PayableSummary(
    Guid RunId, Guid VendorId, string Vendor, string Code, bool VendorArchived,
    DateOnly Month, int Version, string TotalAmount, string PaidAmount, string RemainingAmount,
    int PaymentCount, DateOnly? DueDate, string? DueDateNote, string? DueDateByEmail,
    DateTimeOffset? DueDateUpdatedAt, DateTimeOffset ApprovedAt, DateTimeOffset? PaidAt,
    DateOnly? LastPaidDate, string Status);

public sealed record PaymentTranche(
    Guid RunId, int Sequence, string Amount, DateOnly PaidDate, string Reference,
    string? Note, Guid ActorId, string ActorEmail, string WorkRole, DateTimeOffset CreatedAt);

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

    public static async Task<PayableSummary[]> List(VendorCheckDbContext db, Guid tenantId,
        bool includeNotes, CancellationToken ct = default)
    {
        var rows = await (
            from p in db.VendorPayables.AsNoTracking()
            join r in db.ReconciliationRuns.AsNoTracking()
                on new { p.TenantId, p.RunId } equals new { r.TenantId, r.RunId }
            join v in db.Vendors.AsNoTracking()
                on new { r.TenantId, r.VendorId } equals new { v.TenantId, v.VendorId }
            where p.TenantId == tenantId
            orderby r.Month descending, v.Code, r.Version descending
            select new
            {
                p.RunId, r.VendorId, Vendor = v.Name, v.Code, v.IsArchived,
                r.Month, r.Version, p.TotalAmount, p.PaidAmount,
                p.DueDate, p.DueDateNote, p.DueDateByEmail, p.DueDateUpdatedAt,
                p.ApprovedAt, p.PaidAt,
                PaymentCount = db.VendorPayments.Count(x => x.TenantId == p.TenantId && x.RunId == p.RunId),
                LastPaidDate = db.VendorPayments
                    .Where(x => x.TenantId == p.TenantId && x.RunId == p.RunId)
                    .OrderByDescending(x => x.Sequence)
                    .Select(x => (DateOnly?)x.PaidDate)
                    .FirstOrDefault()
            }).ToArrayAsync(ct);

        return rows.Select(x => new PayableSummary(
            x.RunId, x.VendorId, x.Vendor, x.Code, x.IsArchived,
            x.Month, x.Version, Format(x.TotalAmount), Format(x.PaidAmount), Format(x.TotalAmount - x.PaidAmount),
            x.PaymentCount, x.DueDate,
            includeNotes ? x.DueDateNote : null,
            includeNotes ? x.DueDateByEmail : null,
            includeNotes ? x.DueDateUpdatedAt : null,
            x.ApprovedAt, x.PaidAt, x.LastPaidDate,
            StatusOf(x.TotalAmount, x.PaidAmount))).ToArray();
    }

    public static async Task<PayableSummary?> Single(VendorCheckDbContext db, Guid tenantId,
        Guid runId, bool includeNotes, CancellationToken ct = default)
    {
        var x = await (
            from p in db.VendorPayables.AsNoTracking()
            join r in db.ReconciliationRuns.AsNoTracking()
                on new { p.TenantId, p.RunId } equals new { r.TenantId, r.RunId }
            join v in db.Vendors.AsNoTracking()
                on new { r.TenantId, r.VendorId } equals new { v.TenantId, v.VendorId }
            where p.TenantId == tenantId && p.RunId == runId
            select new
            {
                p.RunId, r.VendorId, Vendor = v.Name, v.Code, v.IsArchived,
                r.Month, r.Version, p.TotalAmount, p.PaidAmount,
                p.DueDate, p.DueDateNote, p.DueDateByEmail, p.DueDateUpdatedAt,
                p.ApprovedAt, p.PaidAt,
                PaymentCount = db.VendorPayments.Count(t => t.TenantId == p.TenantId && t.RunId == p.RunId),
                LastPaidDate = db.VendorPayments
                    .Where(t => t.TenantId == p.TenantId && t.RunId == p.RunId)
                    .OrderByDescending(t => t.Sequence)
                    .Select(t => (DateOnly?)t.PaidDate)
                    .FirstOrDefault()
            }).SingleOrDefaultAsync(ct);

        return x == null ? null : new PayableSummary(
            x.RunId, x.VendorId, x.Vendor, x.Code, x.IsArchived,
            x.Month, x.Version, Format(x.TotalAmount), Format(x.PaidAmount), Format(x.TotalAmount - x.PaidAmount),
            x.PaymentCount, x.DueDate,
            includeNotes ? x.DueDateNote : null,
            includeNotes ? x.DueDateByEmail : null,
            includeNotes ? x.DueDateUpdatedAt : null,
            x.ApprovedAt, x.PaidAt, x.LastPaidDate,
            StatusOf(x.TotalAmount, x.PaidAmount));
    }

    public static async Task<PaymentTranche[]> Payments(VendorCheckDbContext db, Guid tenantId,
        Guid? runId = null, CancellationToken ct = default)
    {
        var query = db.VendorPayments.AsNoTracking().Where(p => p.TenantId == tenantId);
        if (runId.HasValue) query = query.Where(p => p.RunId == runId.Value);
        var rows = await query.OrderBy(p => p.RunId).ThenBy(p => p.Sequence).ToArrayAsync(ct);
        return rows.Select(p => new PaymentTranche(
            p.RunId, p.Sequence, Format(p.Amount), p.PaidDate, p.Reference,
            p.Note, p.ActorId, p.ActorEmail, p.WorkRole, p.CreatedAt)).ToArray();
    }

    // Both payment routes hold the vendor lock until commit. Tranches are append-only, numbered from 1.
    public static async Task<(int CurrentSequence, string? Conflict)> CheckPayment(
        VendorCheckDbContext db, VendorPayable payable, int expectedSequence, string reference)
    {
        var references = await db.VendorPayments
            .Where(p => p.TenantId == payable.TenantId && p.RunId == payable.RunId)
            .Select(p => p.Reference).ToArrayAsync();
        if (references.Length != expectedSequence) return (references.Length, "stale_sequence");

        var key = reference.Trim().Normalize();
        if (references.Any(r => string.Equals(r.Trim().Normalize(), key, StringComparison.OrdinalIgnoreCase)))
            return (references.Length, "duplicate_reference");
        return (references.Length, null);
    }

    public static VendorPayment Entry(Account actor, Guid runId, int sequence, decimal amount,
        DateOnly paidDate, string reference, string? note) => new()
    {
        TenantId = actor.TenantId,
        RunId = runId,
        Sequence = sequence,
        Amount = amount,
        PaidDate = paidDate,
        Reference = reference,
        Note = note,
        ActorId = actor.UserId,
        ActorEmail = actor.Email,
        WorkRole = actor.WorkRole
    };
}
