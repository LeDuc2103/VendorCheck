using System.Net;
using System.Net.Mail;
using System.Net.Mime;
using System.Text;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

internal static class EmailDelivery
{
    public static async Task Send(Gmail config, string to, string subject, string body, CancellationToken token, bool ascii = false)
    {
        var live = LocalDatabase.IsCloud || LocalDatabase.Name == "vendorcheck";
        using var client = new SmtpClient(live ? "smtp.gmail.com" : "127.0.0.1", live ? 587 : 5192)
        {
            EnableSsl = true,
            DeliveryMethod = SmtpDeliveryMethod.Network,
            UseDefaultCredentials = false,
            Credentials = new NetworkCredential(config.Sender, config.AppPassword)
        };
        using var mail = new MailMessage(config.Sender, to, subject, body)
        {
            BodyEncoding = ascii ? Encoding.ASCII : Encoding.UTF8,
            BodyTransferEncoding = ascii ? TransferEncoding.SevenBit : TransferEncoding.Base64
        };
        await client.SendMailAsync(mail, token);
    }
}
