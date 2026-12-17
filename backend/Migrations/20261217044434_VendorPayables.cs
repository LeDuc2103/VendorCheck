using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class VendorPayables : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "VendorPayables",
                columns: table => new
                {
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    RunId = table.Column<Guid>(type: "uuid", nullable: false),
                    TotalAmount = table.Column<decimal>(type: "numeric(22,0)", precision: 22, scale: 0, nullable: false),
                    PaidAmount = table.Column<decimal>(type: "numeric(22,0)", precision: 22, scale: 0, nullable: false, defaultValue: 0m),
                    DueDate = table.Column<DateOnly>(type: "date", nullable: true),
                    DueDateNote = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    DueDateByEmail = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: true),
                    DueDateUpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    ApprovedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    PaidAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "clock_timestamp()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_VendorPayables", x => new { x.TenantId, x.RunId });
                    table.CheckConstraint("payable_amounts", "\"TotalAmount\" > 0 AND \"PaidAmount\" >= 0 AND \"PaidAmount\" <= \"TotalAmount\"\nAND ((\"PaidAmount\" = \"TotalAmount\") = (\"PaidAt\" IS NOT NULL))");
                    table.CheckConstraint("payable_due_note", "(\"DueDateNote\" IS NULL OR length(btrim(\"DueDateNote\")) > 0)\nAND (\"DueDate\" IS NULL OR (\"DueDate\" >= DATE '2000-01-01' AND \"DueDate\" <= DATE '9998-12-31'))");
                    table.ForeignKey(
                        name: "FK_VendorPayables_ReconciliationRuns_TenantId_RunId",
                        columns: x => new { x.TenantId, x.RunId },
                        principalTable: "ReconciliationRuns",
                        principalColumns: new[] { "TenantId", "RunId" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "VendorPayments",
                columns: table => new
                {
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    RunId = table.Column<Guid>(type: "uuid", nullable: false),
                    Sequence = table.Column<int>(type: "integer", nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(22,0)", precision: 22, scale: 0, nullable: false),
                    PaidDate = table.Column<DateOnly>(type: "date", nullable: false),
                    Reference = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    Note = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorEmail = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: false),
                    WorkRole = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "clock_timestamp()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_VendorPayments", x => new { x.TenantId, x.RunId, x.Sequence });
                    table.CheckConstraint("vendor_payment", "\"Sequence\" > 0 AND \"Amount\" > 0\nAND \"PaidDate\" >= DATE '2000-01-01' AND \"PaidDate\" <= DATE '9998-12-31'\nAND length(btrim(\"Reference\")) > 0\nAND (\"Note\" IS NULL OR length(btrim(\"Note\")) > 0)\nAND \"WorkRole\" IN ('Owner','Accountant')");
                    table.ForeignKey(
                        name: "FK_VendorPayments_VendorPayables_TenantId_RunId",
                        columns: x => new { x.TenantId, x.RunId },
                        principalTable: "VendorPayables",
                        principalColumns: new[] { "TenantId", "RunId" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_VendorPayables_TenantId_DueDate",
                table: "VendorPayables",
                columns: new[] { "TenantId", "DueDate" });

            migrationBuilder.Sql("""
                CREATE POLICY backfill_approvals ON public."ApprovalEvents" FOR SELECT TO vendorcheck_owner USING (true);

                INSERT INTO public."VendorPayables"
                    ("TenantId", "RunId", "TotalAmount", "PaidAmount", "ApprovedAt", "PaidAt", "CreatedAt")
                SELECT a."TenantId", a."RunId", a."Amount",
                       COALESCE(p."Amount", 0),
                       a."CreatedAt", p."CreatedAt", a."CreatedAt"
                FROM public."ApprovalEvents" a
                LEFT JOIN public."ApprovalEvents" p
                    ON p."TenantId" = a."TenantId" AND p."RunId" = a."RunId" AND p."State" = 'Paid'
                WHERE a."State" = 'Approved' AND a."Amount" IS NOT NULL;

                INSERT INTO public."VendorPayments"
                    ("TenantId", "RunId", "Sequence", "Amount", "PaidDate", "Reference", "Note",
                     "ActorId", "ActorEmail", "WorkRole", "CreatedAt")
                SELECT p."TenantId", p."RunId", 1, p."Amount",
                       (p."CreatedAt" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
                       p."Reference", NULLIF(btrim(p."Note"), ''),
                       p."ActorId", p."ActorEmail", p."WorkRole", p."CreatedAt"
                FROM public."ApprovalEvents" p
                WHERE p."State" = 'Paid' AND p."Amount" IS NOT NULL AND p."Reference" IS NOT NULL;

                DROP POLICY backfill_approvals ON public."ApprovalEvents";

                ALTER TABLE public."VendorPayables" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."VendorPayables" FORCE ROW LEVEL SECURITY;
                CREATE POLICY tenant_scope ON public."VendorPayables"
                    USING ("TenantId" = nullif(current_setting('vendorcheck.tenant_id', true),'')::uuid)
                    WITH CHECK ("TenantId" = nullif(current_setting('vendorcheck.tenant_id', true),'')::uuid);
                GRANT SELECT, INSERT ON public."VendorPayables" TO vendorcheck_app;
                GRANT UPDATE ("PaidAmount", "PaidAt", "DueDate", "DueDateNote", "DueDateByEmail", "DueDateUpdatedAt")
                    ON public."VendorPayables" TO vendorcheck_app;

                ALTER TABLE public."VendorPayments" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."VendorPayments" FORCE ROW LEVEL SECURITY;
                CREATE POLICY tenant_scope ON public."VendorPayments"
                    USING ("TenantId" = nullif(current_setting('vendorcheck.tenant_id', true),'')::uuid)
                    WITH CHECK ("TenantId" = nullif(current_setting('vendorcheck.tenant_id', true),'')::uuid);
                GRANT SELECT, INSERT ON public."VendorPayments" TO vendorcheck_app;

                CREATE FUNCTION public.check_vendor_payment() RETURNS trigger
                LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $pay$
                DECLARE
                    total numeric(22,0);
                    paid_sum numeric(22,0);
                    last_seq integer;
                BEGIN
                    SELECT "TotalAmount" INTO total FROM public."VendorPayables"
                    WHERE "TenantId" = NEW."TenantId" AND "RunId" = NEW."RunId" FOR UPDATE;
                    IF NOT FOUND THEN
                        RAISE EXCEPTION 'Missing payable' USING ERRCODE = '23503';
                    END IF;
                    SELECT COALESCE(sum("Amount"), 0), COALESCE(max("Sequence"), 0)
                    INTO paid_sum, last_seq
                    FROM public."VendorPayments"
                    WHERE "TenantId" = NEW."TenantId" AND "RunId" = NEW."RunId";
                    IF NEW."Sequence" <> last_seq + 1 THEN
                        RAISE EXCEPTION 'Out-of-order payment sequence' USING ERRCODE = '23514';
                    END IF;
                    IF paid_sum + NEW."Amount" > total THEN
                        RAISE EXCEPTION 'Payment exceeds payable total' USING ERRCODE = '23514';
                    END IF;
                    RETURN NEW;
                END;
                $pay$;
                REVOKE ALL ON FUNCTION public.check_vendor_payment() FROM PUBLIC;
                CREATE TRIGGER validate_vendor_payment BEFORE INSERT ON public."VendorPayments"
                    FOR EACH ROW EXECUTE FUNCTION public.check_vendor_payment();

                CREATE FUNCTION public.check_vendor_payable_update() RETURNS trigger
                LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $payable$
                BEGIN
                    IF OLD."PaidAt" IS NOT NULL THEN
                        RAISE EXCEPTION 'Settled payable is immutable' USING ERRCODE = '23514';
                    END IF;
                    IF NEW."PaidAmount" < OLD."PaidAmount" THEN
                        RAISE EXCEPTION 'Paid amount cannot decrease' USING ERRCODE = '23514';
                    END IF;
                    RETURN NEW;
                END;
                $payable$;
                REVOKE ALL ON FUNCTION public.check_vendor_payable_update() FROM PUBLIC;
                CREATE TRIGGER validate_vendor_payable_update BEFORE UPDATE ON public."VendorPayables"
                    FOR EACH ROW EXECUTE FUNCTION public.check_vendor_payable_update();
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve payable and payment history.");
    }
}
