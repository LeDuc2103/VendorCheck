using Microsoft.EntityFrameworkCore;

namespace VendorCheck.Api.Data;

public sealed partial class VendorCheckDbContext(DbContextOptions<VendorCheckDbContext> options) : DbContext(options)
{
    public DbSet<ApprovalEvent> ApprovalEvents => Set<ApprovalEvent>();
    public DbSet<VendorPayable> VendorPayables => Set<VendorPayable>();
    public DbSet<VendorPayment> VendorPayments => Set<VendorPayment>();
    public DbSet<VendorPaymentReversal> VendorPaymentReversals => Set<VendorPaymentReversal>();
    public DbSet<AdminEvent> AdminEvents => Set<AdminEvent>();
    public DbSet<DataProtectionKeyRow> DataProtectionKeys => Set<DataProtectionKeyRow>();
    public DbSet<OtpChallengeRow> OtpChallenges => Set<OtpChallengeRow>();
    public DbSet<Tenant> Tenants => Set<Tenant>();
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<Vendor> Vendors => Set<Vendor>();
    public DbSet<VendorContract> VendorContracts => Set<VendorContract>();
    public DbSet<ReconciliationRun> ReconciliationRuns => Set<ReconciliationRun>();
    public DbSet<ReconciliationRow> ReconciliationRows => Set<ReconciliationRow>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        ConfigureSubscriptions(model);
        ConfigureTrials(model);
        var tenant = model.Entity<Tenant>();
        tenant.HasKey(t => t.TenantId);
        tenant.Property(t => t.TenantId).ValueGeneratedNever();
        tenant.Property(t => t.IsBlocked).HasDefaultValue(false);
        tenant.Property(t => t.Revision).HasDefaultValue(0).IsConcurrencyToken();
        tenant.Property(t => t.Plan).HasMaxLength(8).HasDefaultValue("Trial");
        tenant.Property(t => t.PurgeAfter).ValueGeneratedOnAddOrUpdate();
        tenant.ToTable(t => t.HasCheckConstraint("valid_plan", "\"Plan\" IN ('Trial','Basic','Pro')"));
        tenant.Property(t => t.Name).HasMaxLength(200);
        tenant.ToTable(t => t.HasCheckConstraint("tenant_name", """btrim("Name") <> ''"""));

        var user = model.Entity<AppUser>();
        user.HasKey(u => u.UserId);
        user.Property(u => u.UserId).ValueGeneratedNever();
        user.Property(u => u.Email).HasMaxLength(254);
        user.Property(u => u.Phone).HasMaxLength(16);
        user.ToTable(t => t.HasCheckConstraint("user_phone",
            """ "Phone" IS NULL OR "Phone" ~ '^[+][1-9][0-9]{7,14}$' """));
        user.HasIndex(u => u.Email).IsUnique();
        user.Property(u => u.Role).HasMaxLength(20);
        user.Property(u => u.WorkRole).HasMaxLength(16).HasDefaultValue("Owner");
        user.Property(u => u.PayableReminders).HasDefaultValue(false);
        user.Property(u => u.ReminderStatus).HasMaxLength(12);
        user.ToTable(t => t.HasCheckConstraint("payable_reminder_state", """
            (NOT "PayableReminders" OR "Role" = 'Owner')
            AND (("ReminderAttemptDay" IS NULL) = ("ReminderStatus" IS NULL))
            AND ("ReminderStatus" IS NULL OR "ReminderStatus" IN ('Sending','Sent','Failed'))
            AND ("ReminderStatus" <> 'Sent' OR "ReminderSentAt" IS NOT NULL)
            """));
        user.ToTable(t => t.HasCheckConstraint("work_role",
            """ "WorkRole" IN ('Owner','Reconciler','Manager','Accountant') """));
        user.Property(u => u.CreatedAt).HasDefaultValueSql("CURRENT_TIMESTAMP");
        user.HasOne<Tenant>().WithMany().HasForeignKey(u => u.TenantId).OnDelete(DeleteBehavior.Restrict);
        user.Property(u => u.MfaLastStep).IsConcurrencyToken();
        user.ToTable(t => t.HasCheckConstraint("admin_mfa_only",
            """ "Role" = 'Admin' OR ("MfaSecret" IS NULL AND "MfaLastStep" IS NULL AND "RecoveryHashes" IS NULL) """));
        user.Property(u => u.IsBlocked).HasDefaultValue(false);
        user.Property(u => u.MustChangePassword).HasDefaultValue(false);
        user.Property(u => u.Revision).HasDefaultValue(0).IsConcurrencyToken();
        user.HasIndex(u => u.Role).IsUnique().HasFilter("\"Role\" = 'Admin'");
        user.ToTable(t => t.HasCheckConstraint("user_role", "\"Role\" IN ('Owner', 'Admin')"));

        var audit = model.Entity<AdminEvent>();
        audit.HasKey(a => a.EventId);
        audit.Property(a => a.Action).HasMaxLength(80);
        audit.Property(a => a.Reason).HasMaxLength(300);
        audit.Property(a => a.CreatedAt).HasDefaultValueSql("CURRENT_TIMESTAMP");
        audit.HasIndex(a => a.CreatedAt);

        var dpKey = model.Entity<DataProtectionKeyRow>();
        dpKey.HasKey(k => k.KeyId);
        dpKey.Property(k => k.KeyId).HasMaxLength(64);
        dpKey.Property(k => k.CreatedAt).HasDefaultValueSql("CURRENT_TIMESTAMP");

        var otpChallenge = model.Entity<OtpChallengeRow>();
        otpChallenge.HasKey(o => new { o.UserId, o.Purpose });
        otpChallenge.Property(o => o.Purpose).HasMaxLength(16);
        otpChallenge.Property(o => o.ChallengeId).HasMaxLength(32);
        otpChallenge.Property(o => o.Channel).HasMaxLength(8);
        otpChallenge.Property(o => o.Destination).HasMaxLength(254);
        otpChallenge.ToTable(t => t.HasCheckConstraint("otp_challenge_valid", """
            "Purpose" IN ('login','purge') AND "Channel" IN ('email','sms')
            AND "Attempts" BETWEEN 0 AND 5 AND "WindowCount" >= 0
            """));

        var vendor = model.Entity<Vendor>();
        vendor.HasKey(v => new { v.TenantId, v.VendorId });
        vendor.Property(v => v.IsArchived).HasDefaultValue(false);
        vendor.Property(v => v.Code).HasMaxLength(64);
        vendor.Property(v => v.Name).HasMaxLength(200);
        vendor.HasIndex(v => new { v.TenantId, v.Code }).IsUnique();
        vendor.HasOne<Tenant>().WithMany().HasForeignKey(v => v.TenantId).OnDelete(DeleteBehavior.Restrict);
        vendor.ToTable(t => t.HasCheckConstraint("vendor_identity", """btrim("Name") <> '' AND btrim("Code") <> ''"""));

        var contract = model.Entity<VendorContract>();
        contract.HasKey(c => new { c.TenantId, c.VendorId, c.ContractId });
        contract.HasOne<Vendor>().WithMany().HasForeignKey(c => new { c.TenantId, c.VendorId }).OnDelete(DeleteBehavior.Cascade);
        contract.Property(c => c.Code).HasMaxLength(80);
        contract.HasIndex(c => new { c.TenantId, c.VendorId, c.StartMonth }).IsUnique().HasFilter("NOT \"IsArchived\"");
        contract.ToTable(t =>
        {
            t.HasCheckConstraint("contract_months", """
                btrim("Code") <> '' AND "StartMonth" <= "EndMonth"
                AND extract(day from "StartMonth") = 1 AND extract(day from "EndMonth") = 1
                """);
            t.HasCheckConstraint("contract_prices", """
                "RegularRate" BETWEEN 1 AND 999999999999 AND "OtRate" BETWEEN 1 AND 999999999999
                AND "HolidayRate" BETWEEN 1 AND 999999999999 AND "NightRate" BETWEEN 1 AND 999999999999
                """);
        });

        var run = model.Entity<ReconciliationRun>();
        run.HasKey(r => new { r.TenantId, r.RunId });
        run.HasOne<Vendor>().WithMany().HasForeignKey(r => new { r.TenantId, r.VendorId }).OnDelete(DeleteBehavior.Restrict);
        run.HasOne<VendorContract>().WithMany().HasForeignKey(r => new { r.TenantId, r.VendorId, r.ContractId })
            .OnDelete(DeleteBehavior.Restrict);
        run.HasIndex(r => new { r.TenantId, r.VendorId, r.Month, r.Version }).IsUnique();
        // The BEFORE INSERT trigger replaces the default and returns the assigned version to EF.
        run.Property(r => r.Version).HasDefaultValue(0);
        run.Property(r => r.CreatedAt).HasDefaultValueSql("CURRENT_TIMESTAMP");
        run.ToTable(t =>
        {
            t.HasCheckConstraint("run_period", """extract(day from "Month") = 1 AND "Version" > 0""");
            t.HasCheckConstraint("run_counts", """
                "Matched" >= 0 AND "Changed" >= 0 AND "MissingFactory" >= 0 AND "MissingVendor" >= 0
                AND "Duplicate" >= 0 AND "Paired" >= 0 AND "Paired" <= "Matched" + "Changed"
                """);
            t.HasCheckConstraint("run_amounts", """
                ("Paired" = 0 AND "Higher" IS NULL AND "Lower" IS NULL)
                OR ("Paired" > 0 AND "Higher" IS NOT NULL AND "Lower" IS NOT NULL AND "Higher" >= 0 AND "Lower" >= 0)
                """);
        });

        var approval = model.Entity<ApprovalEvent>();
        approval.HasKey(e => new { e.TenantId, e.RunId, e.Step });
        approval.HasOne<ReconciliationRun>().WithMany().HasForeignKey(e => new { e.TenantId, e.RunId })
            .OnDelete(DeleteBehavior.Cascade);
        approval.Property(e => e.ActorEmail).HasMaxLength(254);
        approval.Property(e => e.WorkRole).HasMaxLength(16);
        approval.Property(e => e.State).HasMaxLength(16);
        approval.Property(e => e.Amount).HasPrecision(22, 0);
        approval.Property(e => e.Note).HasMaxLength(300);
        approval.Property(e => e.Reference).HasMaxLength(80);
        approval.Property(e => e.CreatedAt).HasDefaultValueSql("clock_timestamp()");
        approval.ToTable(t => t.HasCheckConstraint("approval_event", """
            ("Amount" IS NULL OR "Amount" > 0)
            AND (("State" IN ('Confirmed','Approved','Paid')) = ("Amount" IS NOT NULL))
            AND (("State" = 'Paid') = ("Reference" IS NOT NULL))
            AND ("Reference" IS NULL OR length(btrim("Reference")) > 0)
            AND (
                ("State" = 'Pending' AND "Step" = 0 AND "WorkRole" IN ('Owner','Reconciler'))
                OR ("State" = 'Returned' AND "Step" IN (1,2) AND "Note" IS NOT NULL AND length(btrim("Note")) >= 5
                    AND "WorkRole" IN ('Owner','Manager'))
                OR ("State" = 'Confirmed' AND "Step" = 1 AND "WorkRole" IN ('Owner','Reconciler'))
                OR ("State" = 'Approved' AND "Step" >= 2 AND "Step" % 2 = 0 AND "WorkRole" IN ('Owner','Manager'))
                OR ("State" = 'Paid' AND "Step" >= 3 AND "Step" % 2 = 1 AND "WorkRole" IN ('Owner','Accountant'))
            )
            """));

        var payable = model.Entity<VendorPayable>();
        payable.HasKey(p => new { p.TenantId, p.RunId });
        payable.HasOne<ReconciliationRun>().WithMany().HasForeignKey(p => new { p.TenantId, p.RunId })
            .OnDelete(DeleteBehavior.Cascade);
        payable.Property(p => p.TotalAmount).HasPrecision(22, 0);
        payable.Property(p => p.PaidAmount).HasPrecision(22, 0).HasDefaultValue(0m);
        payable.Property(p => p.DueDateNote).HasMaxLength(300);
        payable.Property(p => p.DueDateByEmail).HasMaxLength(254);
        payable.Property(p => p.CreatedAt).HasDefaultValueSql("clock_timestamp()");
        payable.HasIndex(p => new { p.TenantId, p.DueDate });
        payable.ToTable(t =>
        {
            t.HasCheckConstraint("payable_amounts", """
                "TotalAmount" > 0 AND "PaidAmount" >= 0 AND "PaidAmount" <= "TotalAmount"
                AND (("PaidAmount" = "TotalAmount") = ("PaidAt" IS NOT NULL))
                """);
            t.HasCheckConstraint("payable_due_note", """
                ("DueDateNote" IS NULL OR length(btrim("DueDateNote")) > 0)
                AND ("DueDate" IS NULL OR ("DueDate" >= DATE '2000-01-01' AND "DueDate" <= DATE '9998-12-31'))
                """);
        });

        var payment = model.Entity<VendorPayment>();
        payment.HasKey(p => new { p.TenantId, p.RunId, p.Sequence });
        payment.HasOne<VendorPayable>().WithMany().HasForeignKey(p => new { p.TenantId, p.RunId })
            .OnDelete(DeleteBehavior.Cascade);
        payment.Property(p => p.Kind).HasMaxLength(16).HasDefaultValue("Payment");
        payment.Property(p => p.Amount).HasPrecision(22, 0);
        payment.Property(p => p.Reference).HasMaxLength(80);
        payment.Property(p => p.Note).HasMaxLength(300);
        payment.Property(p => p.ActorEmail).HasMaxLength(254);
        payment.Property(p => p.WorkRole).HasMaxLength(16);
        payment.Property(p => p.CreatedAt).HasDefaultValueSql("clock_timestamp()");
        payment.HasIndex(p => new { p.TenantId, p.RunId, p.ReversesSequence })
            .IsUnique()
            .HasFilter("\"ReversesSequence\" IS NOT NULL");
        payment.ToTable(t => t.HasCheckConstraint("vendor_payment", """
            "Sequence" > 0
            AND "PaidDate" >= DATE '2000-01-01' AND "PaidDate" <= DATE '9998-12-31'
            AND length(btrim("Reference")) > 0
            AND ("Note" IS NULL OR length(btrim("Note")) > 0)
            AND (
                ("Kind" = 'Payment' AND "Amount" > 0 AND "ReversesSequence" IS NULL AND "WorkRole" IN ('Owner','Accountant'))
                OR ("Kind" = 'Reversal' AND "Amount" < 0 AND "ReversesSequence" IS NOT NULL
                    AND "ReversesSequence" >= 1 AND "ReversesSequence" < "Sequence" AND "WorkRole" IN ('Owner','Manager'))
            )
            """));

        var reversal = model.Entity<VendorPaymentReversal>();
        reversal.HasKey(r => new { r.TenantId, r.ReversalId });
        reversal.Property(r => r.ReversalId).ValueGeneratedNever();
        reversal.HasOne<VendorPayable>().WithMany().HasForeignKey(r => new { r.TenantId, r.RunId })
            .OnDelete(DeleteBehavior.Cascade);
        reversal.HasOne<VendorPayment>().WithMany().HasForeignKey(r => new { r.TenantId, r.RunId, r.TargetSequence })
            .OnDelete(DeleteBehavior.Cascade);
        reversal.Property(r => r.Amount).HasPrecision(22, 0);
        reversal.Property(r => r.TargetReference).HasMaxLength(80);
        reversal.Property(r => r.Status).HasMaxLength(16).HasDefaultValue("Pending");
        reversal.Property(r => r.Reason).HasMaxLength(300);
        reversal.Property(r => r.RequestedByEmail).HasMaxLength(254);
        reversal.Property(r => r.RequestedByRole).HasMaxLength(16);
        reversal.Property(r => r.CreatedAt).HasDefaultValueSql("clock_timestamp()");
        reversal.Property(r => r.ResolvedByEmail).HasMaxLength(254);
        reversal.Property(r => r.ResolvedByRole).HasMaxLength(16);
        reversal.Property(r => r.DecisionNote).HasMaxLength(300);
        reversal.HasIndex(r => new { r.TenantId, r.RunId })
            .IsUnique()
            .HasFilter("\"Status\" = 'Pending'");
        reversal.HasIndex(r => new { r.TenantId, r.RunId, r.CreatedAt });
        reversal.ToTable(t => t.HasCheckConstraint("vendor_payment_reversal", """
            "TargetSequence" >= 1 AND "Amount" > 0
            AND length(btrim("TargetReference")) > 0
            AND length(btrim("Reason")) >= 5
            AND "RequestedByRole" IN ('Owner','Accountant')
            AND ("DecisionNote" IS NULL OR length(btrim("DecisionNote")) > 0)
            AND (
                ("Status" = 'Pending' AND "ResolvedById" IS NULL AND "ResolvedByEmail" IS NULL
                    AND "ResolvedByRole" IS NULL AND "ResolvedAt" IS NULL AND "ReversalSequence" IS NULL)
                OR ("Status" = 'Approved' AND "ResolvedById" IS NOT NULL AND "ResolvedById" <> "RequestedById"
                    AND "ResolvedByRole" IN ('Owner','Manager') AND "ResolvedAt" IS NOT NULL
                    AND "ReversalSequence" IS NOT NULL AND "ReversalSequence" > "TargetSequence")
                OR ("Status" = 'Rejected' AND "ResolvedById" IS NOT NULL AND "ResolvedById" <> "RequestedById"
                    AND "ResolvedByRole" IN ('Owner','Manager') AND "ResolvedAt" IS NOT NULL
                    AND "DecisionNote" IS NOT NULL AND length(btrim("DecisionNote")) >= 5
                    AND "ReversalSequence" IS NULL)
                OR ("Status" = 'Cancelled' AND "ResolvedById" = "RequestedById"
                    AND "ResolvedAt" IS NOT NULL AND "ReversalSequence" IS NULL)
            )
            """));

        var row = model.Entity<ReconciliationRow>();
        // Repeated worker codes must remain visible. Only the source row number is unique per side.
        row.HasKey(r => new { r.TenantId, r.RunId, r.Source, r.RowNumber });
        row.HasOne<ReconciliationRun>().WithMany().HasForeignKey(r => new { r.TenantId, r.RunId }).OnDelete(DeleteBehavior.Restrict);
        row.Property(r => r.Source).HasMaxLength(7);
        row.Property(r => r.WorkerCode).HasMaxLength(128);
        row.Property(r => r.Holiday).HasDefaultValue(0m);
        row.Property(r => r.Night).HasDefaultValue(0m);
        row.ToTable(t =>
        {
            t.HasCheckConstraint("row_identity", """
                "Source" IN ('factory', 'vendor') AND "RowNumber" BETWEEN 2 AND 10001 AND btrim("WorkerCode") <> ''
                """);
            t.HasCheckConstraint("row_contract_fields", """
                "Holiday" BETWEEN 0 AND 9999.99 AND "Holiday" = round("Holiday", 2)
                AND "Night" BETWEEN 0 AND 9999.99 AND "Night" = round("Night", 2)
                AND "Night" <= "Hours" + "Ot" + "Holiday"
                AND ("Source" = 'vendor' OR num_nonnulls("RegularRate","OtRate","HolidayRate","NightRate") = 0)
                AND ("RegularRate" IS NULL OR "RegularRate" BETWEEN 0 AND 999999999999)
                AND ("OtRate" IS NULL OR "OtRate" BETWEEN 0 AND 999999999999)
                AND ("HolidayRate" IS NULL OR "HolidayRate" BETWEEN 0 AND 999999999999)
                AND ("NightRate" IS NULL OR "NightRate" BETWEEN 0 AND 999999999999)
                """);
            t.HasCheckConstraint("row_values", """
                "Hours" BETWEEN 0 AND 9999.99 AND "Hours" = round("Hours", 2)
                AND "Ot" BETWEEN 0 AND 9999.99 AND "Ot" = round("Ot", 2)
                AND ("Amount" IS NULL OR "Amount" BETWEEN 0 AND 999999999999)
                """);
        });
    }
}
