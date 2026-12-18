using System.ComponentModel.DataAnnotations;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VendorCheck.Api.Data;
using VendorCheck.Api.Services;

namespace VendorCheck.Api.Controllers;

[ApiController, Authorize(Roles = "Owner"), RequestSizeLimit(1024)]
[Route("api/v1/payables/reminders")]
public sealed class PayableRemindersController(PayableReminders reminders) : ControllerBase
{
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public record Preference([Required] bool? Enabled);

    [HttpGet]
    public Task<IActionResult> Get(CancellationToken ct) => Settings(null, ct);

    [HttpPost]
    public Task<IActionResult> Update(Preference input, CancellationToken ct) => Settings(input.Enabled, ct);

    private async Task<IActionResult> Settings(bool? enabled, CancellationToken ct)
    {
        var actor = AuthController.Current(User);
        if (!WorkRoles.CanManagePayable(actor.WorkRole)) return Forbid();
        var state = await reminders.Preferences(actor, enabled, ct);
        if (state == null) return StatusCode(503, new { code = "reminders_unavailable" });
        return Ok(state);
    }

    // Vercel invokes the production path via GET. A session cookie never authorizes delivery.
    [HttpGet("/api/cron/payable-reminders"), AllowAnonymous]
    public async Task<IActionResult> Dispatch(CancellationToken ct)
    {
        var secret = PayableReminders.CronSecret();
        if (secret == null || !HttpMethods.IsGet(Request.Method)
            || !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(Request.Headers.Authorization.ToString()),
                Encoding.UTF8.GetBytes("Bearer " + secret))) return Unauthorized();
        var result = await reminders.Dispatch(ct);
        if (result == null) return StatusCode(503);
        return result.Failed == 0 ? Ok(result) : StatusCode(502, result);
    }
}
