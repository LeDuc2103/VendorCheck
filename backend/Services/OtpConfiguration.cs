using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

public sealed record Gmail(string Sender, string AppPassword, string AdminEmail);
public sealed record Twilio(string AccountSid, string Token, string From, string AdminPhone);
public sealed record OtpSettings(Gmail? Email = null, Twilio? Sms = null);

public sealed class OtpConfiguration(IDataProtectionProvider provider)
{
    private readonly IDataProtector protector = provider.CreateProtector("VendorCheck.Delivery.v1");
    private static readonly string FileName = CredentialFiles.Resolve("VC_OTP_CONFIG_FILE", "otp.config.protected");

    public static string? NormalizePhone(string input)
    {
        var digits = input.Trim().Replace(" ", "").Replace("-", "").Replace(".", "");
        if (digits.StartsWith('0')) digits = "+84" + digits[1..];
        var pattern = digits.StartsWith("+84", StringComparison.Ordinal)
            ? @"^\+84[35789][0-9]{8}$" : @"^\+[1-9][0-9]{7,14}$";
        return Regex.IsMatch(digits, pattern) ? digits : null;
    }

    public static bool CanReceiveMail(string input) =>
        input.Length <= 254 && !AuthService.InvalidEmail(input) && MailAddress.TryCreate(input, out var mail)
        && mail.Host.Contains('.') && !mail.Host.EndsWith(".local", StringComparison.OrdinalIgnoreCase);

    internal OtpSettings Read()
    {
        if (LocalDatabase.IsCloud) return ReadFromEnvironment();
        // Isolated test databases can only use the loopback mail and SMS fixtures.
        if (LocalDatabase.Name != "vendorcheck")
            return new(new("sender@example.invalid", "fixture", "admin@example.invalid"),
                new("AC" + new string('0', 32), "fixture", "+12025550100", "+12025550101"));
        if (!File.Exists(FileName)) return new();
        var json = protector.Unprotect(File.ReadAllText(FileName));
        return JsonSerializer.Deserialize<OtpSettings>(json) ?? throw new JsonException();
    }

    private static string? CleanEnv(string name) =>
        Environment.GetEnvironmentVariable(name)?.Trim().Trim('"', '\'').Trim();

    private static OtpSettings ReadFromEnvironment()
    {
        Gmail? email = null;
        var sender = CleanEnv("VC_GMAIL_SENDER");
        var appPasswordRaw = CleanEnv("VC_GMAIL_APP_PASSWORD");
        var appPassword = string.IsNullOrEmpty(appPasswordRaw)
            ? null
            : Regex.Replace(appPasswordRaw, @"\s+", "");
        var adminEmail = CleanEnv("VC_ADMIN_EMAIL");
        if (string.IsNullOrEmpty(adminEmail)) adminEmail = sender;
        if (!string.IsNullOrEmpty(sender) && !string.IsNullOrEmpty(appPassword) &&
            !string.IsNullOrEmpty(adminEmail) && CanReceiveMail(sender) && CanReceiveMail(adminEmail))
            email = new(sender, appPassword, adminEmail);

        Twilio? sms = null;
        var sid = CleanEnv("VC_TWILIO_ACCOUNT_SID");
        var token = CleanEnv("VC_TWILIO_AUTH_TOKEN");
        var from = CleanEnv("VC_TWILIO_FROM");
        var adminPhoneRaw = CleanEnv("VC_ADMIN_PHONE");
        var adminPhone = string.IsNullOrEmpty(adminPhoneRaw) ? null : NormalizePhone(adminPhoneRaw);
        if (!string.IsNullOrEmpty(sid) && !string.IsNullOrEmpty(token) &&
            !string.IsNullOrEmpty(from) && adminPhone != null)
            sms = new(sid, token, from, adminPhone);

        return new(email, sms);
    }

    private static string Ask(string prompt)
    {
        Console.Write(prompt + " > ");
        return Console.ReadLine()?.Trim() ?? "";
    }

    private static string Secret(string prompt)
    {
        Console.Write(prompt + " (ẩn khi nhập) > ");
        var result = new StringBuilder();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);
            if (key.Key == ConsoleKey.Enter) break;
            if (key.Key == ConsoleKey.Backspace && result.Length > 0) result.Length--;
            else if (!char.IsControl(key.KeyChar)) result.Append(key.KeyChar);
        }
        Console.WriteLine();
        return result.ToString().Trim();
    }

    public int Configure()
    {
        if (LocalDatabase.Name != "vendorcheck" || Console.IsInputRedirected) return 1;
        Console.OutputEncoding = Encoding.UTF8;
        Console.WriteLine("VendorCheck · Cài đặt OTP cho máy này. Tên đăng nhập admin vẫn là admin@vendorcheck.local.");
        var current = Read();
        var email = current.Email;
        var sms = current.Sms;
        Console.WriteLine($"Email {(email is null ? "chưa bật" : "đang bật")} · SMS {(sms is null ? "chưa bật" : "đang bật")}");
        Console.WriteLine("Chỉ nhập tại đây. Không chia sẻ mật khẩu hay mã OTP. Việc lưu cấu hình chưa gửi tin.");
        var choice = Ask("1. Cài Gmail   2. Cài SMS Twilio   3. Cài cả hai   4. Tắt Gmail   5. Tắt SMS   Enter để thoát");
        if (choice == "") return 0;
        if (choice is not ("1" or "2" or "3" or "4" or "5")) return 1;
        if (choice is "1" or "3")
        {
            var sender = Ask("Địa chỉ Gmail dùng để gửi mã");
            var recipient = Ask("Email thật nhận mã admin (Enter để dùng địa chỉ gửi)");
            if (recipient == "") recipient = sender;
            if (!CanReceiveMail(sender) || !CanReceiveMail(recipient))
            {
                Console.WriteLine("Cần địa chỉ email hợp lệ, không dùng đuôi .local.");
                return 1;
            }
            var password = Secret("Mật khẩu ứng dụng Google 16 ký tự").Replace(" ", "");
            if (password.Length != 16) { Console.WriteLine("Kiểm tra mật khẩu ứng dụng Google."); return 1; }
            email = new(sender, password, recipient);
        }
        if (choice is "2" or "3")
        {
            var phone = NormalizePhone(Ask("Số di động nhận mã admin (0… hoặc +84…)"));
            var sid = Ask("Twilio Account SID");
            var from = Ask("Twilio Messaging Service SID (MG…) hoặc số gửi quốc tế (+…)");
            if (phone is null || !Regex.IsMatch(sid, "^AC[a-fA-F0-9]{32}$") ||
                !Regex.IsMatch(from, @"^(MG[a-fA-F0-9]{32}|\+[1-9][0-9]{7,14})$"))
            {
                Console.WriteLine("Kiểm tra số nhận, Account SID và dịch vụ gửi.");
                return 1;
            }
            var token = Secret("Twilio Auth Token");
            if (token.Length == 0) return 1;
            sms = new(sid, token, from, phone);
        }
        if (choice == "4") email = null;
        if (choice == "5") sms = null;
        if (email is null && sms is null) { Console.WriteLine("Cần giữ ít nhất một kênh nhận mã."); return 1; }
        if (Ask("Gõ LUU để lưu cấu hình và áp dụng cho các lần gửi tiếp theo") != "LUU") return 0;

        Directory.CreateDirectory(Path.GetDirectoryName(FileName)!);
        var encrypted = protector.Protect(JsonSerializer.Serialize(new OtpSettings(email, sms)));
        var temp = FileName + "." + Guid.NewGuid().ToString("N");
        File.WriteAllText(temp, encrypted);
        File.Move(temp, FileName, overwrite: true);
        Console.WriteLine("Đã lưu cấu hình mã hóa. Mở lại màn hình đăng nhập để chọn kênh nhận OTP.");
        return 0;
    }
}
