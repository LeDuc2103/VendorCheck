using Microsoft.EntityFrameworkCore;

namespace VendorCheck.Api.Data;

public sealed class PlanPrice
{
    public required string Plan { get; set; }
    public int Months { get; set; }
    public long? Amount { get; set; }
    public int Revision { get; set; }
}

public sealed class SubscriptionOrder
{
    public required string Code { get; set; }
    public Guid TenantId { get; set; }
    public Guid BuyerId { get; set; }
    public int TenantRevision { get; set; }
    public required string Plan { get; set; }
    public int Months { get; set; }
    public long Amount { get; set; }
    public required string Bank { get; set; }
    public required string AccountNumber { get; set; }
    public required string Status { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? PaidAt { get; set; }
    public DateTimeOffset? NextCheckAt { get; set; }
    public DateOnly? AccessUntil { get; set; }
}

public sealed class SubscriptionReceipt
{
    public long TransactionId { get; set; }
    public Guid? ApiId { get; set; }
    public string? BankReference { get; set; }
    public Guid TenantId { get; set; }
    public required string Code { get; set; }
    public long Amount { get; set; }
    public DateTimeOffset TransferredAt { get; set; }
    public DateTimeOffset ReceivedAt { get; set; }
    public required string Outcome { get; set; }
    public Guid? ReviewedBy { get; set; }
    public DateTimeOffset? ReviewedAt { get; set; }
    public string? Note { get; set; }
}

public sealed partial class VendorCheckDbContext
{
    public DbSet<PlanPrice> PlanPrices => Set<PlanPrice>();
    public DbSet<SubscriptionOrder> SubscriptionOrders => Set<SubscriptionOrder>();
    public DbSet<SubscriptionReceipt> SubscriptionReceipts => Set<SubscriptionReceipt>();

    private static void ConfigureSubscriptions(ModelBuilder model)
    {
        var price = model.Entity<PlanPrice>();
        price.HasKey(p => new { p.Plan, p.Months });
        price.Property(p => p.Plan).HasMaxLength(8);
        price.Property(p => p.Revision).IsConcurrencyToken();
        price.ToTable(t => t.HasCheckConstraint("valid_subscription_price", """
            "Plan" IN ('Basic','Pro') AND "Months" IN (1,3,6,12)
            AND ("Amount" IS NULL OR "Amount" BETWEEN 1 AND 999999999999) AND "Revision" >= 0
            """));

        var order = model.Entity<SubscriptionOrder>();
        order.HasKey(o => o.Code);
        order.Property(o => o.Code).HasMaxLength(19);
        order.HasAlternateKey(o => new { o.TenantId, o.Code });
        order.HasOne<Tenant>().WithMany().HasForeignKey(o => o.TenantId).OnDelete(DeleteBehavior.Cascade);
        order.Property(o => o.Plan).HasMaxLength(8);
        order.HasOne<PlanPrice>().WithMany().HasForeignKey(o => new { o.Plan, o.Months }).OnDelete(DeleteBehavior.Restrict);
        order.Property(o => o.Status).HasMaxLength(12).IsConcurrencyToken();
        order.Property(o => o.Bank).HasMaxLength(64);
        order.Property(o => o.AccountNumber).HasMaxLength(40);
        order.HasIndex(o => o.TenantId).IsUnique().HasFilter("\"Status\" = 'Pending'");
        order.HasIndex(o => new { o.TenantId, o.CreatedAt });
        order.ToTable(t => t.HasCheckConstraint("valid_subscription_order", """
            "Code" ~ '^VCK[A-F0-9]{16}$' AND "Amount" BETWEEN 1 AND 999999999999
            AND "ExpiresAt" > "CreatedAt" AND "Status" IN ('Pending','Expired','Cancelled','Paid','Review')
            AND ("Status"='Paid') = ("AccessUntil" IS NOT NULL)
            AND ("Status"='Paid') = ("PaidAt" IS NOT NULL)
            """));

        var receipt = model.Entity<SubscriptionReceipt>();
        receipt.HasKey(r => r.TransactionId);
        receipt.Property(r => r.TransactionId).ValueGeneratedNever();
        receipt.Property(r => r.BankReference).HasMaxLength(160);
        receipt.HasIndex(r => r.ApiId).IsUnique().HasFilter("\"ApiId\" IS NOT NULL");
        receipt.HasIndex(r => new { r.Code, r.BankReference }).HasFilter("\"BankReference\" IS NOT NULL");
        receipt.HasOne<SubscriptionOrder>().WithMany().HasForeignKey(r => new { r.TenantId, r.Code })
            .HasPrincipalKey(o => new { o.TenantId, o.Code }).OnDelete(DeleteBehavior.Cascade);
        receipt.Property(r => r.Outcome).HasMaxLength(20);
        receipt.Property(r => r.Note).HasMaxLength(300);
        receipt.Property(r => r.ReviewedAt).IsConcurrencyToken();
        receipt.HasIndex(r => r.Code).IsUnique().HasFilter("\"Outcome\" = 'Applied'");
        receipt.HasIndex(r => r.ReceivedAt);
        receipt.ToTable(t => t.HasCheckConstraint("valid_subscription_receipt", """
            (("TransactionId" > 0 AND "ApiId" IS NULL) OR ("TransactionId" < 0 AND "ApiId" IS NOT NULL))
            AND "Amount" > 0 AND "Outcome" IN ('Applied','AmountMismatch','Expired','Cancelled','Changed','Duplicate','Review','InvalidTime')
            AND (("ReviewedBy" IS NULL AND "ReviewedAt" IS NULL AND "Note" IS NULL) OR
                 ("ReviewedBy" IS NOT NULL AND "ReviewedAt" IS NOT NULL AND "Note" IS NOT NULL
                  AND length(btrim("Note")) >= 5 AND "Outcome" <> 'Applied'))
            """));
    }
}
