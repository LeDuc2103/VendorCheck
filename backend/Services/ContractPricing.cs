using System.Globalization;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

public sealed record ContractLine(string Id, string Expected, string? Delta, string[] WrongRates, string[] MissingRates);
public sealed record ContractReview(VendorContract Contract, ContractLine[] Lines, string? Expected,
    string? Requested, string? Higher, string? Lower);

public static class ContractPricing
{
    private static string Money(decimal value) => value.ToString("0", CultureInfo.InvariantCulture);

    // Night is a supplement on hours already counted. Round once per worker.
    public static ContractReview Calculate(VendorContract c, ReconciliationRow[] rows)
    {
        var factory = rows.Where(r => r.Source == "factory").ToLookup(r => r.WorkerCode, StringComparer.Ordinal);
        var vendor = rows.Where(r => r.Source == "vendor").ToLookup(r => r.WorkerCode, StringComparer.Ordinal);
        List<ContractLine> lines = [];
        decimal total = 0, requested = 0, higher = 0, lower = 0;
        bool hasAmount = false;
        foreach (var group in factory)
        {
            var partners = vendor[group.Key];
            if (group.Count() != 1 || partners.Count() != 1) continue;
            var x = group.Single();
            var y = partners.Single();
            var expected = decimal.Round(x.Hours * c.RegularRate + x.Ot * c.OtRate +
                x.Holiday * c.HolidayRate + x.Night * c.NightRate, 0, MidpointRounding.AwayFromZero);
            total += expected;
            List<string> wrong = [], missing = [];
            void Check(string name, decimal hours, long? declared, long rate)
            {
                if (hours == 0) return;
                if (!declared.HasValue) missing.Add(name);
                else if (declared.Value != rate) wrong.Add(name);
            }
            Check("Thường", y.Hours, y.RegularRate, c.RegularRate);
            Check("Tăng ca", y.Ot, y.OtRate, c.OtRate);
            Check("Ngày lễ", y.Holiday, y.HolidayRate, c.HolidayRate);
            Check("Phụ cấp đêm", y.Night, y.NightRate, c.NightRate);
            string? difference = null;
            if (y.Amount is long amount)
            {
                hasAmount = true;
                requested += amount;
                decimal delta = amount - expected;
                difference = Money(delta);
                if (delta > 0) higher += delta;
                else lower -= delta;
            }
            lines.Add(new(group.Key, Money(expected), difference, [.. wrong], [.. missing]));
        }
        return new(c, [.. lines], lines.Count > 0 ? Money(total) : null, hasAmount ? Money(requested) : null,
            hasAmount ? Money(higher) : null, hasAmount ? Money(lower) : null);
    }
}
