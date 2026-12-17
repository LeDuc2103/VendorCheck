using System.Globalization;
using VendorCheck.Api.Models;

namespace VendorCheck.Api.Services;

public sealed class ReconciliationService
{
    public PreviewResponse Preview(WorkRow[] factory, WorkRow[] vendor)
    {
        var left = factory.ToLookup(row => row.Id.Trim(), StringComparer.Ordinal);
        var right = vendor.ToLookup(row => row.Id.Trim(), StringComparer.Ordinal);
        var keys = left.Select(g => g.Key).Union(right.Select(g => g.Key), StringComparer.Ordinal);
        int matched = 0, changed = 0, missingFactory = 0, missingVendor = 0, duplicate = 0, paired = 0;
        long higher = 0, lower = 0;
        foreach (var key in keys)
        {
            var a = left[key];
            var b = right[key];
            // A duplicate always needs verification, even when the other list has no entry.
            if (a.Count() > 1 || b.Count() > 1) { duplicate++; continue; }
            if (!a.Any()) { missingFactory++; continue; }
            if (!b.Any()) { missingVendor++; continue; }
            var x = a.Single();
            var y = b.Single();
            if (x.Hours == y.Hours && x.Ot == y.Ot && x.Holiday == y.Holiday && x.Night == y.Night &&
                (!x.Amount.HasValue || !y.Amount.HasValue || x.Amount == y.Amount)) matched++;
            else changed++;

            if (x.Amount is long original && y.Amount is long invoiced)
            {
                paired++;
                long delta = invoiced - original;
                if (delta > 0) higher += delta;
                else lower -= delta;
            }
        }

        // Aggregated VND can exceed JavaScript's safe integer range.
        string? Money(long value) => paired == 0 ? null : value.ToString(CultureInfo.InvariantCulture);
        return new PreviewResponse(
            matched, changed, missingFactory, missingVendor, duplicate, paired,
            Money(higher), Money(lower), Money(higher - lower));
    }
}
