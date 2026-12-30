using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.HttpOverrides;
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
if (args is ["--reset-admin"])
{
    await AuthService.ResetAdmin();
    return;
}

var cloud = LocalDatabase.IsCloud;
var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(server =>
{
    if (cloud)
    {
        var port = int.TryParse(Environment.GetEnvironmentVariable("PORT"), out var p) && p is > 0 and <= 65535 ? p : 80;
        server.ListenAnyIP(port);
        server.Limits.MaxRequestBodySize = 4_500_000;
    }
    else
    {
        server.Listen(IPAddress.Loopback, LocalDatabase.Name == "vendorcheck" ? 5189 : 5191, listen => listen.UseHttps());
        server.Limits.MaxRequestBodySize = 8 * 1024 * 1024;
    }
    server.AddServerHeader = false;
});
builder.Services.AddProblemDetails();
builder.Services.AddRequestDecompression();
builder.Services.AddDbContext<VendorCheckDbContext>(options => options.UseNpgsql(LocalDatabase.Connection()));
builder.Services.AddScoped<ReconciliationService>();
builder.Services.AddScoped<PayableReminders>();
if (!cloud && LocalDatabase.Name == "vendorcheck") builder.Services.AddHostedService<LocalReminderSchedule>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddSingleton<SePaySettings>();
builder.Services.AddSingleton<SePayClient>();
builder.Services.AddSingleton<SubscriptionWatch>();
builder.Services.AddScoped<SubscriptionPayments>();
var dp = builder.Services.AddDataProtection()
    .SetApplicationName(cloud ? "VendorCheck.Cloud.v1" : "VendorCheck.Secure.v1." + LocalDatabase.Name);
if (cloud)
{
    builder.Services.AddSingleton<CloudKeyRepository>();
    builder.Services.AddOptions<KeyManagementOptions>()
        .Configure<CloudKeyRepository>((options, repo) => options.XmlRepository = repo);
    builder.Services.Configure<ForwardedHeadersOptions>(options =>
    {
        options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto | ForwardedHeaders.XForwardedHost;
        // Vercel is the single ingress and replaces X-Forwarded-For at the edge.
        options.ForwardLimit = 1;
        options.KnownIPNetworks.Clear();
        options.KnownProxies.Clear();
    });
}
builder.Services.AddSingleton<OtpConfiguration>();
builder.Services.AddSingleton<OtpService>();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
{
    options.Cookie.Name = cloud ? "VendorCheck.Session" : LocalDatabase.Name == "vendorcheck" ? "VendorCheck.Otp" : "VendorCheck.Test";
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
        var original = AuthController.Current(context.Principal!);
        var renewal = context.HttpContext.GetEndpoint()?.Metadata.GetMetadata<AllowRenewalAttribute>() != null;
        var current = await auth.ValidateSession(original, renewal);
        if (current == null) context.RejectPrincipal();
        else if (current.TenantRevision != original.TenantRevision)
        {
            context.ReplacePrincipal(AuthController.Principal(current));
            context.ShouldRenew = true;
        }
    };
});
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("Console", p => p.RequireAuthenticatedUser().RequireRole("Admin").RequireClaim("amr", "mfa"));
    options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAssertion(_ => false).Build();
});
var loginLimits = new LoginLimits();
builder.Services.AddSingleton(loginLimits);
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
    options.AddFixedWindowLimiter("trial-intake", limiter =>
    {
        limiter.PermitLimit = 20;
        limiter.Window = TimeSpan.FromMinutes(1);
    });
    options.AddPolicy("auth", loginLimits);
});
builder.Services.AddControllers().AddJsonOptions(options =>
{
    options.AllowInputFormatterExceptionMessages = false;
    options.JsonSerializerOptions.NumberHandling = JsonNumberHandling.Strict;
    options.JsonSerializerOptions.AllowDuplicateProperties = false;
});

var allowedHosts = (Environment.GetEnvironmentVariable("VC_ALLOWED_HOSTS") ?? "")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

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
if (cloud) app.UseForwardedHeaders();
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
    var readOnly = HttpMethods.IsGet(request.Method) || HttpMethods.IsHead(request.Method);
    // SePay authenticates its raw JSON separately. No other POST loses the origin guard.
    var webhook = HttpMethods.IsPost(request.Method) &&
        context.GetEndpoint()?.Metadata.GetMetadata<SePayEndpointAttribute>() != null;

    if (webhook && request.Headers.ContainsKey("Content-Encoding"))
    {
        context.Response.StatusCode = StatusCodes.Status415UnsupportedMediaType;
        return;
    }
    if (cloud)
    {
        var isHealthProbe = readOnly && request.Path == "/api/health";
        if ((!isHealthProbe && !request.IsHttps) ||
            (allowedHosts.Length > 0 && !allowedHosts.Contains(request.Host.Host, StringComparer.OrdinalIgnoreCase)) ||
            (!readOnly && !webhook &&
             (request.Headers["X-VendorCheck"] != "1" ||
              (request.Headers.TryGetValue("Origin", out var origin) &&
               !string.Equals(origin.ToString(), $"https://{request.Host}", StringComparison.OrdinalIgnoreCase)))))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
    }
    else
    {
        // Local same-origin JSON API. Cross-site forms cannot set this header.
        var main = LocalDatabase.Name == "vendorcheck";
        var frontend = main ? 5187 : 5190;
        var apiPort = main ? 5189 : 5191;
        if (!request.IsHttps || request.Host.Host != "127.0.0.1" ||
            (request.Host.Port != frontend && request.Host.Port != apiPort) ||
            (!readOnly && !webhook &&
             (request.Headers["X-VendorCheck"] != "1" ||
              (request.Headers.TryGetValue("Origin", out var origin) && origin != $"https://{request.Host}"))))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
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
app.Use(async (context, next) =>
{
    var hasEncoding = context.Request.Headers.ContainsKey("Content-Encoding");
    try { await next(); }
    catch (BadHttpRequestException ex) when (ex.StatusCode == StatusCodes.Status413PayloadTooLarge)
    {
        if (!context.Response.HasStarted)
            await Results.Problem(
                title: "Dữ liệu quá lớn",
                detail: "Dữ liệu đối soát vượt giới hạn dung lượng cho phép.",
                statusCode: StatusCodes.Status413PayloadTooLarge).ExecuteAsync(context);
    }
    catch (Exception ex) when (hasEncoding && (ex is InvalidDataException || ex.InnerException is InvalidDataException))
    {
        if (!context.Response.HasStarted)
            await Results.Problem(
                title: "Dữ liệu nén không hợp lệ",
                detail: "Không thể giải nén dữ liệu gửi lên.",
                statusCode: StatusCodes.Status400BadRequest).ExecuteAsync(context);
    }
    catch (Exception ex) when (hasEncoding &&
        (ex is InvalidOperationException || ex.InnerException is InvalidOperationException) &&
        ((ex.Message + " " + ex.InnerException?.Message).Contains("size", StringComparison.OrdinalIgnoreCase) ||
         (ex.Message + " " + ex.InnerException?.Message).Contains("limit", StringComparison.OrdinalIgnoreCase)))
    {
        if (!context.Response.HasStarted)
            await Results.Problem(
                title: "Dữ liệu quá lớn",
                detail: "Dữ liệu đối soát sau giải nén vượt giới hạn dung lượng cho phép.",
                statusCode: StatusCodes.Status413PayloadTooLarge).ExecuteAsync(context);
    }
});
app.UseRequestDecompression();
app.MapControllers();
app.MapFallback(() => Results.NotFound()).AllowAnonymous();

app.Run();
