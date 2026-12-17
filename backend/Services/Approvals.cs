using System.Globalization;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;

namespace VendorCheck.Api.Services;

public sealed record ApprovalBasis(string? Expected, string? Requested, string[] Warnings);
public sealed record ApprovalEntry(int Step, string State, Guid ActorId, string ActorEmail, string WorkRole,
    string? Amount, string? Note, string? Reference, DateTimeOffset CreatedAt);

public static class Approvals
{
    public static ApprovalEvent Entry(Account actor, Guid runId, int step, string state, decimal? amount = null,
        string? note = null, string? reference = null) => new()
    {
        TenantId = actor.TenantId, RunId = runId, Step = step, State = state, ActorId = actor.UserId,
        ActorEmail = actor.Email, WorkRole = actor.WorkRole, Amount = amount, Note = note, Reference = reference
    };

    public static async Task<ApprovalEntry[]> Timeline(VendorCheckDbContext db, Guid tenant, Guid run)
    {
        var events = await db.ApprovalEvents.AsNoTracking().Where(e => e.TenantId == tenant && e.RunId == run)
            .OrderBy(e => e.Step).ToArrayAsync();
        return events.Select(e => new ApprovalEntry(e.Step, e.State, e.ActorId, e.ActorEmail, e.WorkRole,
            e.Amount?.ToString("0", CultureInfo.InvariantCulture), e.Note, e.Reference, e.CreatedAt)).ToArray();
    }

    public static Task<Guid?> Latest(VendorCheckDbContext db, Guid tenant, Guid vendor, DateOnly month) =>
        db.ReconciliationRuns.Where(r => r.TenantId == tenant && r.VendorId == vendor && r.Month == month)
            .OrderByDescending(r => r.Version).Select(r => (Guid?)r.RunId).FirstOrDefaultAsync();

    // Only suggest a contract total if it covers the entire run, never a subtotal of eligible workers.
    public static async Task<ApprovalBasis> Basis(VendorCheckDbContext db, ReconciliationRun run)
    {
        var rows = await History.Rows(db, run.TenantId, run.RunId);
        var supplier = rows.Where(r => r.Source == "vendor").ToArray();
        var requested = supplier.Length > 0 && supplier.All(r => r.Amount.HasValue)
            ? supplier.Sum(r => (decimal)r.Amount!.Value).ToString("0", CultureInfo.InvariantCulture) : null;
        var contract = run.ContractId == null ? null : await db.VendorContracts.AsNoTracking()
            .SingleAsync(c => c.TenantId == run.TenantId && c.VendorId == run.VendorId && c.ContractId == run.ContractId);
        var review = contract == null ? null : ContractPricing.Calculate(contract, rows);
        var complete = run.MissingFactory == 0 && run.MissingVendor == 0 && run.Duplicate == 0;
        List<string> warnings = [];
        if (review == null) warnings.Add("Phiên này chưa có đơn giá hợp đồng.");
        if (!complete) warnings.Add("Có mã trùng hoặc thiếu. Số đề nghị bao gồm mọi dòng bảng kê.");
        if (requested == null) warnings.Add("Bảng kê chưa đủ số tiền đề nghị.");
        if (run.Changed > 0) warnings.Add("Hai bảng có dòng chênh lệch.");
        if (review != null)
        {
            if (review.Lines.Any(l => l.Delta != null && l.Delta != "0"))
                warnings.Add("Số tiền đề nghị khác hợp đồng ở ít nhất một dòng.");
            if (review.Lines.Any(l => l.WrongRates.Length > 0 || l.MissingRates.Length > 0))
                warnings.Add("Bảng kê có đơn giá thiếu hoặc sai.");
        }
        return new(complete ? review?.Expected : null, requested, [.. warnings]);
    }
}
