using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;
using VendorCheck.Api.Controllers;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using System.Net;
using System.Text.Json.Serialization;
using VendorCheck.Api.Services;

if (args is ["--init-admin"])
{
    await AuthService.CreateAdmin();
    return;
}

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(server =>
{
    server.Listen(IPAddress.Loopback, LocalDatabase.Name == "vendorcheck" ? 5189 : 5191, listen => listen.UseHttps());
    server.AddServerHeader = false;
    server.Limits.MaxRequestBodySize = 8 * 1024 * 1024;
});
builder.Services.AddProblemDetails();
builder.Services.AddDbContext<VendorCheckDbContext>(options => options.UseNpgsql(LocalDatabase.Connection()));
builder.Services.AddScoped<ReconciliationService>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddDataProtection().SetApplicationName("VendorCheck.Secure.v1." + LocalDatabase.Name);
builder.Services.AddSingleton<OtpConfiguration>();
builder.Services.AddSingleton<OtpService>();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
{
    options.Cookie.Name = LocalDatabase.Name == "vendorcheck" ? "VendorCheck.Otp" : "VendorCheck.Test";
    options.Cookie.Path = "/api";
    options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Strict;
    options.ExpireTimeSpan = TimeSpan.FromHours(8);
    options.SlidingExpiration = false;
    options.Events.OnValidatePrincipal = async context =>
    {
        if (context.HttpContext.GetEndpoint()?.Metadata.GetMetadata<IAllowAnonymous>() != null) return;
        var auth = context.HttpContext.RequestServices.GetRequiredService<AuthService>();
        if (!await auth.IsMember(AuthController.Current(context.Principal!))) context.RejectPrincipal();
    };
});
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("Console", p => p.RequireAuthenticatedUser().RequireRole("Admin").RequireClaim("amr", "mfa"));
    options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAssertion(_ => false).Build();
});
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    foreach (var policy in new[] { "purge", "purge-otp" })
    {
        options.AddFixedWindowLimiter(policy, limiter =>
        {
            limiter.PermitLimit = 5;
            limiter.Window = TimeSpan.FromMinutes(1);
        });
    }
    options.AddFixedWindowLimiter("auth", limiter =>
    {
        limiter.PermitLimit = LocalDatabase.Name == "vendorcheck" ? 20 : 200;
        limiter.Window = TimeSpan.FromMinutes(1);
    });
});
builder.Services.AddControllers().AddJsonOptions(options =>
{
    options.AllowInputFormatterExceptionMessages = false;
    options.JsonSerializerOptions.NumberHandling = JsonNumberHandling.Strict;
    options.JsonSerializerOptions.AllowDuplicateProperties = false;
});

var app = builder.Build();
if (args is ["--setup-otp"])
{
    try { Environment.ExitCode = app.Services.GetRequiredService<OtpConfiguration>().Configure(); }
    catch (Exception)
    {
        Console.Error.WriteLine("Không thể đọc hoặc lưu cấu hình OTP. Hãy kiểm tra tài khoản Windows và khóa bảo vệ.");
        Environment.ExitCode = 1;
    }
    return;
}
app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseRouting();
app.Use(async (context, next) =>
{
    context.Response.Headers.CacheControl = "no-store";
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["Referrer-Policy"] = "no-referrer";
    context.Response.Headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'";
    var request = context.Request;
    // Local same-origin JSON API. Cross-site forms cannot set this header.
    var main = LocalDatabase.Name == "vendorcheck";
    var frontend = main ? 5187 : 5190;
    var apiPort = main ? 5189 : 5191;
    if (!request.IsHttps || request.Host.Host != "127.0.0.1" ||
        (request.Host.Port != frontend && request.Host.Port != apiPort) ||
        (!HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method) &&
         (request.Headers["X-VendorCheck"] != "1" ||
          (request.Headers.TryGetValue("Origin", out var origin) && origin != $"https://{request.Host}"))))
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return;
    }
    await next();
    if (context.Response.StatusCode == 403 || (context.Response.StatusCode == 401 &&
        request.Path != "/api/v1/auth/me"))
        app.Logger.LogWarning("Access denied ({Status}) at {Endpoint}", context.Response.StatusCode,
            context.GetEndpoint()?.DisplayName);
});
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapFallback(() => Results.NotFound()).AllowAnonymous();

app.Run();
