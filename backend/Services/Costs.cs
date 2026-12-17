using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

public sealed record MonthlyCost(Guid RunId, Guid VendorId, string Vendor, string Code,
    DateOnly Month, int Version, int Paired, string? Higher, string? Lower, string? Factory, string? Invoiced);

public static class Costs
{
    // One snapshot, at most twelve months. Pick the newest version BEFORE filtering on Paired.
    public static Task<MonthlyCost[]> Read(VendorCheckDbContext db, Guid tenantId, DateOnly through, CancellationToken ct)
    {
        var start = through.Year == 1 && through.Month < 12 ? DateOnly.MinValue : through.AddMonths(-11);
        return db.Database.SqlQuery<MonthlyCost>($"""
            WITH latest AS (
                SELECT DISTINCT ON ("VendorId", "Month")
                    "TenantId", "RunId", "VendorId", "Month", "Version", "Paired", "Higher", "Lower"
                FROM public."ReconciliationRuns"
                WHERE "TenantId" = {tenantId} AND "Month" BETWEEN {start} AND {through}
                ORDER BY "VendorId", "Month", "Version" DESC
            )
            SELECT r."RunId", r."VendorId", v."Name" AS "Vendor", v."Code", r."Month", r."Version", r."Paired",
                r."Higher"::text AS "Higher", r."Lower"::text AS "Lower", totals."Factory", totals."Invoiced"
            FROM latest r
            JOIN public."Vendors" v ON v."TenantId" = r."TenantId" AND v."VendorId" = r."VendorId"
            CROSS JOIN LATERAL (
                SELECT sum(p.factory)::text AS "Factory", sum(p.invoiced)::text AS "Invoiced"
                FROM (
                    SELECT max("Amount") FILTER (WHERE "Source" = 'factory') AS factory,
                           max("Amount") FILTER (WHERE "Source" = 'vendor') AS invoiced
                    FROM public."ReconciliationRows"
                    WHERE "TenantId" = r."TenantId" AND "RunId" = r."RunId" AND r."Paired" > 0
                    GROUP BY "WorkerCode"
                    HAVING count(*) = 2 AND count("Amount") = 2
                        AND count(*) FILTER (WHERE "Source" = 'factory') = 1
                ) p
            ) totals
            ORDER BY r."Month" DESC, v."Code"
            """).ToArrayAsync(ct);
    }
}
