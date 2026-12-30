using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;

namespace VendorCheck.Api.Services;

public static class History
{
    public static async Task<object> Catalog(VendorCheckDbContext db, Guid id, bool admin, Guid? viewer = null)
    {
        var vendors = await db.Vendors.Where(v => v.TenantId == id && (admin || !v.IsArchived))
            .OrderBy(v => v.Name).Select(v => new { v.VendorId, v.Code, v.Name, v.IsArchived }).ToListAsync();
        var contracts = await db.VendorContracts.AsNoTracking().Where(c => c.TenantId == id)
            .OrderBy(c => c.IsArchived).ThenByDescending(c => c.StartMonth).ThenBy(c => c.Code).ToArrayAsync();
        var runs = await (from r in db.ReconciliationRuns
            join v in db.Vendors on new { r.TenantId, r.VendorId } equals new { v.TenantId, v.VendorId }
            join p in db.VendorPayables on new { r.TenantId, r.RunId } equals new { p.TenantId, p.RunId } into payableGroup
            from p in payableGroup.DefaultIfEmpty()
            where r.TenantId == id orderby r.CreatedAt descending
            select new { r.RunId, r.ContractId, r.VendorId, vendor = v.Name, v.Code, r.Month, r.Version, r.CreatedAt,
                r.Matched, r.Changed, r.MissingFactory, r.MissingVendor, r.Duplicate, r.Paired,
                state = db.ApprovalEvents.Where(e => e.TenantId == r.TenantId && e.RunId == r.RunId)
                    .OrderByDescending(e => e.Step).Select(e => e.State).FirstOrDefault() ?? "Legacy",
                preparedByMe = viewer != null && db.ApprovalEvents.Any(e => e.TenantId == r.TenantId &&
                    e.RunId == r.RunId && e.ActorId == viewer && (e.State == "Pending" || e.State == "Confirmed")),
                hasPendingReversal = p != null && db.VendorPaymentReversals.Any(x =>
                    x.TenantId == r.TenantId && x.RunId == r.RunId && x.Status == "Pending"),
                payableTotal = p == null ? null : p.TotalAmount.ToString(),
                payablePaid = p == null ? null : p.PaidAmount.ToString(),
                dueDate = p == null ? (DateOnly?)null : p.DueDate,
                net = (r.Higher - r.Lower).ToString() }).ToArrayAsync();
        return new { vendors, runs, contracts, today = AccessScope.Today };
    }

    public static Task<ReconciliationRow[]> Rows(VendorCheckDbContext db, Guid id, Guid runId) =>
        db.ReconciliationRows.AsNoTracking().Where(r => r.TenantId == id && r.RunId == runId)
            .OrderBy(r => r.Source).ThenBy(r => r.RowNumber).ToArrayAsync();

    public static async Task<object?> Detail(VendorCheckDbContext db, Guid id, Guid runId, bool includeContract)
    {
        var rows = await Rows(db, id, runId);
        if (rows.Length == 0) return null;
        if (!includeContract) return rows;
        var contract = await (from r in db.ReconciliationRuns
            join c in db.VendorContracts on new { r.TenantId, r.VendorId, r.ContractId }
                equals new { c.TenantId, c.VendorId, ContractId = (Guid?)c.ContractId }
            where r.TenantId == id && r.RunId == runId select c).SingleOrDefaultAsync();
        var payable = await Payables.Single(db, id, runId, includeNotes: true);
        var payments = payable == null ? [] : await Payables.Payments(db, id, runId);
        return new { rows, events = await Approvals.Timeline(db, id, runId),
            payable, payments,
            review = contract == null ? null : ContractPricing.Calculate(contract, rows) };
    }

    // Only compare older -> newer within one tenant, vendor and period, even for archived vendors.
    public static async Task<bool> IsPair(VendorCheckDbContext db, Guid tenantId, Guid before, Guid after)
    {
        if (before == after) return false;
        var runs = await db.ReconciliationRuns
            .Where(r => r.TenantId == tenantId && (r.RunId == before || r.RunId == after))
            .OrderBy(r => r.Version)
            .Select(r => new { r.RunId, r.VendorId, r.Month, r.Version }).ToArrayAsync();
        return runs.Length == 2 && runs[0].RunId == before && runs[0].Version < runs[1].Version &&
            runs[0].VendorId == runs[1].VendorId && runs[0].Month == runs[1].Month;
    }

    public static async Task<object?> Comparison(VendorCheckDbContext db, Guid tenantId, Guid before, Guid after)
    {
        if (!await IsPair(db, tenantId, before, after)) return null;
        var older = await Rows(db, tenantId, before);
        var newer = await Rows(db, tenantId, after);
        return older.Length == 0 || newer.Length == 0 ? null : new { before = older, after = newer };
    }

    public static async Task InsertRows(VendorCheckDbContext db, ReconciliationRun run, ReconciliationRow[] rows)
    {
        // One parameter per column. INSERT keeps tenant row policies and the caller's transaction.
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO public."ReconciliationRows"
                ("TenantId", "RunId", "Source", "RowNumber", "WorkerCode", "Hours", "Ot", "Holiday", "Night",
                 "Amount", "RegularRate", "OtRate", "HolidayRate", "NightRate")
            SELECT {run.TenantId}, {run.RunId}, r.*
            FROM unnest(
                {rows.Select(r => r.Source).ToArray()},
                {rows.Select(r => r.RowNumber).ToArray()},
                {rows.Select(r => r.WorkerCode).ToArray()},
                {rows.Select(r => r.Hours).ToArray()},
                {rows.Select(r => r.Ot).ToArray()},
                {rows.Select(r => r.Holiday).ToArray()},
                {rows.Select(r => r.Night).ToArray()},
                {rows.Select(r => r.Amount).ToArray()},
                {rows.Select(r => r.RegularRate).ToArray()},
                {rows.Select(r => r.OtRate).ToArray()},
                {rows.Select(r => r.HolidayRate).ToArray()},
                {rows.Select(r => r.NightRate).ToArray()}
            ) AS r
            """);
        if (inserted != rows.Length) throw new InvalidOperationException("Incomplete reconciliation rows.");
    }

    public static IEnumerable<ReconciliationRow> ConvertRows(WorkRow[] rows, string source, ReconciliationRun run) =>
        rows.Select((r, i) => new ReconciliationRow
        {
            TenantId = run.TenantId, RunId = run.RunId, Source = source, RowNumber = r.Row ?? i + 2,
            WorkerCode = r.Id.Trim(), Hours = r.Hours, Ot = r.Ot, Amount = r.Amount,
            Holiday = r.Holiday, Night = r.Night, RegularRate = r.RegularRate, OtRate = r.OtRate,
            HolidayRate = r.HolidayRate, NightRate = r.NightRate
        });
}
