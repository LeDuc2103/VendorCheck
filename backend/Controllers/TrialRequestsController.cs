using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Services;

namespace VendorCheck.Api.Controllers;

[ApiController, Route("api/v1/trial-requests"), RequestSizeLimit(4096)]
public sealed class TrialRequestsController(VendorCheckDbContext db) : ControllerBase
{
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public record Input(
        [Required, MaxLength(200)] string Company, [Required, MaxLength(100)] string Contact,
        [Required, EmailAddress, MaxLength(254)] string Email, [Required, MaxLength(32)] string Phone,
        [Required, RegularExpression("^(google|facebook|instagram|tiktok|chodev|linkedin|zalo|direct)$")] string Source,
        [Required, RegularExpression("^(Trial|Basic|Pro|Demo)$")] string Interest,
        [Required] bool? Consent, string? Website = null);

    [HttpPost, AllowAnonymous, EnableRateLimiting("trial-intake")]
    public async Task<IActionResult> Submit(Input input, CancellationToken ct)
    {
        var phone = OtpConfiguration.NormalizePhone(input.Phone);
        if (input.Consent != true || !OtpConfiguration.CanReceiveMail(input.Email) || phone == null ||
            input.Company.Trim().Length < 2 || input.Contact.Trim().Length < 2 ||
            new[] { input.Company, input.Contact, input.Email, input.Phone }.Any(s => s.Any(char.IsControl)))
            return BadRequest();

        // A filled bot trap and a repeated submission get the same acknowledgement.
        // Never expose whether a contact or an account exists, or overwrite an open enquiry.
        if (string.IsNullOrEmpty(input.Website))
        {
            var lead = new TrialRequest
            {
                Company = input.Company.Trim(), Contact = input.Contact.Trim(), Phone = phone,
                Email = input.Email.Trim().ToLowerInvariant(), Source = input.Source, Interest = input.Interest
            };
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            // A new request must not be lost to the unique index between day 90
            // and the next scheduled cleanup. Only remove this contact's expired row.
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                SET LOCAL vendorcheck.trial_cleanup='on';
                DELETE FROM public."TrialRequests"
                    WHERE "Email"={lead.Email} AND "Status" IN ('New','Contacted')
                    AND "CreatedAt"<=now()-interval '90 days';
                SET LOCAL vendorcheck.trial_cleanup='off';
                SET LOCAL vendorcheck.trial_form='on';
                INSERT INTO public."TrialRequests"
                    ("Id","Company","Contact","Email","Phone","Source","Interest","ConsentVersion","CreatedAt","Status")
                VALUES ({lead.Id},{lead.Company},{lead.Contact},{lead.Email},{lead.Phone},{lead.Source},
                        {lead.Interest},{lead.ConsentVersion},now(),'New') ON CONFLICT DO NOTHING
                """, ct);
            await tx.CommitAsync(ct);
        }
        return Accepted(new { received = true });
    }
}

// All actions in this partial controller require the existing Console policy (Admin + MFA).
public sealed partial class AdminController
{
    [HttpGet("trial-requests")]
    public async Task<IActionResult> Trials(CancellationToken ct, int page = 1, string? status = null, string? source = null)
    {
        if (page is < 1 or > 100000 || status?.Length > 16 || source?.Length > 20) return BadRequest();
        await Database.ClearExpiredTrials(ct);
        await using var tx = await Database.BeginAdmin(Actor);
        var all = Database.TrialRequests.AsNoTracking();
        var counts = await all.GroupBy(x => new { x.Source, x.Status })
            .Select(g => new { g.Key.Source, g.Key.Status, count = g.Count() }).ToArrayAsync(ct);
        if (status != null) all = all.Where(x => x.Status == status);
        if (source != null) all = all.Where(x => x.Source == source);
        var items = await all.OrderByDescending(x => x.CreatedAt).ThenBy(x => x.Id)
            .Skip((page - 1) * 20).Take(20).ToArrayAsync(ct);
        return Ok(new { counts, items });
    }

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public record TrialAction([Required] string From, [Required] string Action);

    [HttpPost("trial-requests/{id:guid}")]
    public async Task<IActionResult> HandleTrial(Guid id, TrialAction input)
    {
        await using var tx = await Database.BeginAdmin(Actor);
        var lead = await Database.TrialRequests.FromSqlInterpolated($"""
            SELECT * FROM public."TrialRequests" WHERE "Id"={id}
                AND "CreatedAt" > now()-interval '90 days' FOR UPDATE
            """).SingleOrDefaultAsync();
        if (lead == null) return NotFound();
        if (lead.Status != input.From) return Conflict();
        if (input.Action == "Delete")
        {
            Database.Remove(lead);
            return await Save(new { removed = true });
        }
        if (lead.Status is "Closed" or "Granted") return Conflict();
        if ((input.Action == "Contacted" && lead.Status == "New") || input.Action == "Closed")
        {
            lead.Status = input.Action;
            return await Save(new { lead.Status });
        }
        if (input.Action != "Grant") return BadRequest();
        // Two contacts at one factory can apply independently. Serialize the name check
        // for trial grants without ever joining a requester to an existing tenant.
        // PostgreSQL's C locale does not fold Vietnamese characters. Use the same
        // Unicode key for the lock and the comparison on local and cloud databases.
        static string CompanyKey(string name) =>
            string.Join(' ', name.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)).Normalize().ToUpperInvariant();
        var key = CompanyKey(lead.Company);
        await Database.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(3815,hashtext({key}))");
        var names = await Database.Tenants.Select(t => t.Name).ToArrayAsync();
        if (names.Any(name => CompanyKey(name) == key) || await Database.Users.AnyAsync(u => u.Email == lead.Email))
            return Conflict(new { code = "trial_exists" });

        var tenant = new Tenant { TenantId = Guid.NewGuid(), Name = lead.Company,
            Plan = "Trial", AccessUntil = AccessScope.Today.AddDays(13) };
        var user = new AppUser { UserId = Guid.NewGuid(), TenantId = tenant.TenantId,
            Phone = lead.Phone, Email = lead.Email, WorkRole = "Owner" };
        Database.Add(tenant);
        Database.Add(user);
        lead.TenantId = tenant.TenantId;
        lead.Status = "Granted";
        Log(tenant.TenantId, tenant.TenantId, "Duyệt dùng thử 14 ngày");
        Log(tenant.TenantId, user.UserId, "Cấp tài khoản", user.WorkRole);
        return await Save(new { tenant.TenantId, tenant.AccessUntil, user.Email, password = AuthService.TemporaryPassword(user) });
    }
}
