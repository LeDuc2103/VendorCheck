using Microsoft.EntityFrameworkCore;

namespace VendorCheck.Api.Data;

public sealed class TrialRequest
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Company { get; set; }
    public required string Contact { get; set; }
    public required string Email { get; set; }
    public required string Phone { get; set; }
    public required string Source { get; set; }
    public required string Interest { get; set; }
    public string Status { get; set; } = "New";
    public string ConsentVersion { get; set; } = "2026-12-24";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public Guid? TenantId { get; set; }
}

public sealed partial class VendorCheckDbContext
{
    public DbSet<TrialRequest> TrialRequests => Set<TrialRequest>();

    public async Task ClearExpiredTrials(CancellationToken ct)
    {
        await using var tx = await Database.BeginTransactionAsync(ct);
        await Database.ExecuteSqlRawAsync("SET LOCAL vendorcheck.trial_cleanup='on'", ct);
        await Database.ExecuteSqlRawAsync("""
            DELETE FROM public."TrialRequests" WHERE "CreatedAt" <= now()-interval '90 days'
            """, ct);
        await tx.CommitAsync(ct);
    }

    private static void ConfigureTrials(ModelBuilder model)
    {
        var lead = model.Entity<TrialRequest>();
        lead.HasKey(x => x.Id);
        lead.Property(x => x.Id).ValueGeneratedNever();
        lead.Property(x => x.Company).HasMaxLength(200);
        lead.Property(x => x.Contact).HasMaxLength(100);
        lead.Property(x => x.Email).HasMaxLength(254);
        lead.Property(x => x.Phone).HasMaxLength(16);
        lead.Property(x => x.Source).HasMaxLength(20);
        lead.Property(x => x.Interest).HasMaxLength(16);
        lead.Property(x => x.Status).HasMaxLength(16);
        lead.Property(x => x.ConsentVersion).HasMaxLength(16);
        lead.HasIndex(x => x.CreatedAt);
        lead.HasIndex(x => x.Email).IsUnique().HasFilter("\"Status\" IN ('New','Contacted')");
        lead.HasOne<Tenant>().WithMany().HasForeignKey(x => x.TenantId).OnDelete(DeleteBehavior.Cascade);
        lead.ToTable(t => t.HasCheckConstraint("valid_trial_request", """
            "Status" IN ('New','Contacted','Granted','Closed')
            AND ("Status"='Granted') = ("TenantId" IS NOT NULL)
            AND "Interest" IN ('Trial','Basic','Pro','Demo')
            AND "Source" IN ('direct','google','facebook','instagram','tiktok','chodev','linkedin','zalo')
            AND "Email"=lower(btrim("Email")) AND length("Email")>0 AND length("Phone")>0
            AND length(btrim("Company"))>0 AND length(btrim("Contact"))>0 AND length("ConsentVersion")>0
            """));
    }
}
