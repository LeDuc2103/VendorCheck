using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using VendorCheck.Api.Models;
using VendorCheck.Api.Services;

namespace VendorCheck.Api.Controllers;

[ApiController, Authorize]
[Route("api/v1/auth")]
[RequestSizeLimit(4096)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AuthController(AuthService auth, LoginLimits limits) : ControllerBase
{
    [HttpPost("login"), AllowAnonymous, EnableRateLimiting("auth")]
    public async Task<IActionResult> Login(LoginRequest input, CancellationToken token)
    {
        if (AuthService.InvalidEmail(input.Email)) return BadRequest();
        var window = limits.Begin(input.NormalizedEmail, Response);
        if (window == null) return StatusCode(StatusCodes.Status429TooManyRequests);
        var result = await auth.Login(input, token);
        if (result.RetryAfter > 0) Response.Headers.RetryAfter = result.RetryAfter.ToString();
        if (result.Challenge != null) return Accepted(result.Challenge);
        if (result.Account is null) return StatusCode(result.Status);
        limits.Verified(input.NormalizedEmail, window);
        return await SignIn(result.Account);
    }

    [HttpGet("me"), AllowRenewal]
    public IActionResult Me() => Ok(Current(User));

    [HttpPost("logout"), AllowAnonymous]
    public async Task<IActionResult> Logout()
    {
        if (User.Identity?.IsAuthenticated == true) await auth.Logout(Current(User));
        await HttpContext.SignOutAsync();
        return NoContent();
    }

    private async Task<IActionResult> SignIn(Account account)
    {
        await HttpContext.SignInAsync(Principal(account));
        return Ok(account);
    }

    internal static ClaimsPrincipal Principal(Account account)
    {
        var identity = new ClaimsIdentity(new[]
        {
            new Claim(ClaimTypes.NameIdentifier, account.UserId.ToString()),
            new Claim("tenant_id", account.TenantId.ToString()),
            new Claim(ClaimTypes.Name, account.Company),
            new Claim(ClaimTypes.Email, account.Email),
            new Claim("plan", account.Plan),
            new Claim("work_role", account.WorkRole),
            new Claim("amr", "mfa"),
            new Claim("revision", account.Revision.ToString()),
            new Claim("tenant_revision", account.TenantRevision.ToString()),
            new Claim("access_until", account.AccessUntil?.ToString("O") ?? ""),
            new Claim(ClaimTypes.Role, account.Role)
        }, CookieAuthenticationDefaults.AuthenticationScheme);
        return new ClaimsPrincipal(identity);
    }

    internal static Account Current(ClaimsPrincipal user) => new(
        Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!),
        Guid.Parse(user.FindFirstValue("tenant_id")!), user.FindFirstValue(ClaimTypes.Name)!,
        user.FindFirstValue(ClaimTypes.Email)!, user.FindFirstValue(ClaimTypes.Role)!,
        int.Parse(user.FindFirstValue("revision")!), int.Parse(user.FindFirstValue("tenant_revision")!),
        DateOnly.TryParseExact(user.FindFirstValue("access_until"), "O", out var until) ? until : null, user.FindFirstValue("plan")!,
        user.FindFirstValue("work_role") ?? "Owner");
}
