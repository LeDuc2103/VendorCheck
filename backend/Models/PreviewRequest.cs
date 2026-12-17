namespace VendorCheck.Api.Models;

public sealed record PreviewRequest(WorkRow[]? Factory, WorkRow[]? Vendor)
{
    private static bool ValidHours(decimal value) =>
        value is >= 0 and < 10000 && decimal.Round(value, 2) == value;

    public static string? ValidateRows(WorkRow?[] rows, bool compareMoney, bool supplier = false)
    {
        bool ValidRate(long? rate) => rate == null || (supplier && rate is >= 0 and <= 999_999_999_999);
        var numbers = new HashSet<int>();
        for (int index = 0; index < rows.Length; index++)
        {
            var item = rows[index];
            if (item is null || string.IsNullOrWhiteSpace(item.Id) || item.Id.Length > 128 || item.Id.Any(char.IsControl))
                return $"Dòng dữ liệu {index + 1} cần mã nhân viên từ 1 đến 128 ký tự.";
            int number = item.Row ?? index + 2;
            if (number is < 2 or > 10001 || !numbers.Add(number))
                return "Số dòng Excel không hợp lệ hoặc trùng.";
            if (!ValidHours(item.Hours) || !ValidHours(item.Ot) || !ValidHours(item.Holiday) || !ValidHours(item.Night))
                return $"Dòng dữ liệu {index + 1} cần số giờ từ 0 đến 9999,99 và tối đa 2 số lẻ.";
            if (item.Night > item.Hours + item.Ot + item.Holiday)
                return $"Dòng dữ liệu {index + 1} có giờ đêm vượt tổng giờ làm.";
            if (!ValidRate(item.RegularRate) || !ValidRate(item.OtRate) ||
                !ValidRate(item.HolidayRate) || !ValidRate(item.NightRate))
                return $"Dòng dữ liệu {index + 1} có đơn giá không hợp lệ.";
            if (item.Amount.HasValue != compareMoney || item.Amount is < 0 or > 999_999_999_999)
                return $"Dòng dữ liệu {index + 1} cần số tiền nguyên từ 0 đến 999999999999 hoặc bỏ qua tiền cho cả cột.";
        }
        return null;
    }
}

public sealed record WorkRow
{
    public int? Row { get; init; }
    public required string Id { get; init; }
    public required decimal Hours { get; init; }
    public required decimal Ot { get; init; }
    public decimal Holiday { get; init; }
    public decimal Night { get; init; }
    public long? RegularRate { get; init; }
    public long? OtRate { get; init; }
    public long? HolidayRate { get; init; }
    public long? NightRate { get; init; }
    public required long? Amount { get; init; }
}
