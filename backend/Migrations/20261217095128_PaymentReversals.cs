using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class PaymentReversals : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "vendor_payment",
                table: "VendorPayments");

            migrationBuilder.DropCheckConstraint(
                name: "approval_event",
                table: "ApprovalEvents");

            migrationBuilder.AddColumn<string>(
                name: "Kind",
                table: "VendorPayments",
                type: "character varying(16)",
                maxLength: 16,
                nullable: false,
                defaultValue: "Payment");

            migrationBuilder.AddColumn<int>(
                name: "ReversesSequence",
                table: "VendorPayments",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "VendorPaymentReversals",
                columns: table => new
                {
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    ReversalId = table.Column<Guid>(type: "uuid", nullable: false),
                    RunId = table.Column<Guid>(type: "uuid", nullable: false),
                    TargetSequence = table.Column<int>(type: "integer", nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(22,0)", precision: 22, scale: 0, nullable: false),
                    TargetReference = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    Status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false, defaultValue: "Pending"),
                    Reason = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    RequestedById = table.Column<Guid>(type: "uuid", nullable: false),
                    RequestedByEmail = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: false),
                    RequestedByRole = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "clock_timestamp()"),
                    ResolvedById = table.Column<Guid>(type: "uuid", nullable: true),
                    ResolvedByEmail = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: true),
                    ResolvedByRole = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    DecisionNote = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    ReversalSequence = table.Column<int>(type: "integer", nullable: true),
                    ResolvedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_VendorPaymentReversals", x => new { x.TenantId, x.ReversalId });
                    table.CheckConstraint("vendor_payment_reversal", "\"TargetSequence\" >= 1 AND \"Amount\" > 0\nAND length(btrim(\"TargetReference\")) > 0\nAND length(btrim(\"Reason\")) >= 5\nAND \"RequestedByRole\" IN ('Owner','Accountant')\nAND (\"DecisionNote\" IS NULL OR length(btrim(\"DecisionNote\")) > 0)\nAND (\n    (\"Status\" = 'Pending' AND \"ResolvedById\" IS NULL AND \"ResolvedByEmail\" IS NULL\n        AND \"ResolvedByRole\" IS NULL AND \"ResolvedAt\" IS NULL AND \"ReversalSequence\" IS NULL)\n    OR (\"Status\" = 'Approved' AND \"ResolvedById\" IS NOT NULL AND \"ResolvedById\" <> \"RequestedById\"\n        AND \"ResolvedByRole\" IN ('Owner','Manager') AND \"ResolvedAt\" IS NOT NULL\n        AND \"ReversalSequence\" IS NOT NULL AND \"ReversalSequence\" > \"TargetSequence\")\n    OR (\"Status\" = 'Rejected' AND \"ResolvedById\" IS NOT NULL AND \"ResolvedById\" <> \"RequestedById\"\n        AND \"ResolvedByRole\" IN ('Owner','Manager') AND \"ResolvedAt\" IS NOT NULL\n        AND \"DecisionNote\" IS NOT NULL AND length(btrim(\"DecisionNote\")) >= 5\n        AND \"ReversalSequence\" IS NULL)\n    OR (\"Status\" = 'Cancelled' AND \"ResolvedById\" = \"RequestedById\"\n        AND \"ResolvedAt\" IS NOT NULL AND \"ReversalSequence\" IS NULL)\n)");
                    table.ForeignKey(
                        name: "FK_VendorPaymentReversals_VendorPayables_TenantId_RunId",
                        columns: x => new { x.TenantId, x.RunId },
                        principalTable: "VendorPayables",
                        principalColumns: new[] { "TenantId", "RunId" },
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_VendorPaymentReversals_VendorPayments_TenantId_RunId_Target~",
                        columns: x => new { x.TenantId, x.RunId, x.TargetSequence },
                        principalTable: "VendorPayments",
                        principalColumns: new[] { "TenantId", "RunId", "Sequence" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_VendorPayments_TenantId_RunId_ReversesSequence",
                table: "VendorPayments",
                columns: new[] { "TenantId", "RunId", "ReversesSequence" },
                unique: true,
                filter: "\"ReversesSequence\" IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "vendor_payment",
                table: "VendorPayments",
                sql: "\"Sequence\" > 0\nAND \"PaidDate\" >= DATE '2000-01-01' AND \"PaidDate\" <= DATE '9998-12-31'\nAND length(btrim(\"Reference\")) > 0\nAND (\"Note\" IS NULL OR length(btrim(\"Note\")) > 0)\nAND (\n    (\"Kind\" = 'Payment' AND \"Amount\" > 0 AND \"ReversesSequence\" IS NULL AND \"WorkRole\" IN ('Owner','Accountant'))\n    OR (\"Kind\" = 'Reversal' AND \"Amount\" < 0 AND \"ReversesSequence\" IS NOT NULL\n        AND \"ReversesSequence\" >= 1 AND \"ReversesSequence\" < \"Sequence\" AND \"WorkRole\" IN ('Owner','Manager'))\n)");

            migrationBuilder.AddCheckConstraint(
                name: "approval_event",
                table: "ApprovalEvents",
                sql: "(\"Amount\" IS NULL OR \"Amount\" > 0)\nAND ((\"State\" IN ('Confirmed','Approved','Paid')) = (\"Amount\" IS NOT NULL))\nAND ((\"State\" = 'Paid') = (\"Reference\" IS NOT NULL))\nAND (\"Reference\" IS NULL OR length(btrim(\"Reference\")) > 0)\nAND (\n    (\"State\" = 'Pending' AND \"Step\" = 0 AND \"WorkRole\" IN ('Owner','Reconciler'))\n    OR (\"State\" = 'Returned' AND \"Step\" IN (1,2) AND \"Note\" IS NOT NULL AND length(btrim(\"Note\")) >= 5\n        AND \"WorkRole\" IN ('Owner','Manager'))\n    OR (\"State\" = 'Confirmed' AND \"Step\" = 1 AND \"WorkRole\" IN ('Owner','Reconciler'))\n    OR (\"State\" = 'Approved' AND \"Step\" >= 2 AND \"Step\" % 2 = 0 AND \"WorkRole\" IN ('Owner','Manager'))\n    OR (\"State\" = 'Paid' AND \"Step\" >= 3 AND \"Step\" % 2 = 1 AND \"WorkRole\" IN ('Owner','Accountant'))\n)");

            migrationBuilder.CreateIndex(
                name: "IX_VendorPaymentReversals_TenantId_RunId",
                table: "VendorPaymentReversals",
                columns: new[] { "TenantId", "RunId" },
                unique: true,
                filter: "\"Status\" = 'Pending'");

            migrationBuilder.CreateIndex(
                name: "IX_VendorPaymentReversals_TenantId_RunId_CreatedAt",
                table: "VendorPaymentReversals",
                columns: new[] { "TenantId", "RunId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_VendorPaymentReversals_TenantId_RunId_TargetSequence",
                table: "VendorPaymentReversals",
                columns: new[] { "TenantId", "RunId", "TargetSequence" });

            migrationBuilder.Sql("""
                ALTER TABLE public."VendorPaymentReversals" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."VendorPaymentReversals" FORCE ROW LEVEL SECURITY;
                CREATE POLICY tenant_scope ON public."VendorPaymentReversals"
                    USING ("TenantId" = nullif(current_setting('vendorcheck.tenant_id', true),'')::uuid)
                    WITH CHECK ("TenantId" = nullif(current_setting('vendorcheck.tenant_id', true),'')::uuid);
                GRANT SELECT, INSERT ON public."VendorPaymentReversals" TO vendorcheck_app;
                GRANT UPDATE ("Status", "ResolvedById", "ResolvedByEmail", "ResolvedByRole",
                              "DecisionNote", "ReversalSequence", "ResolvedAt")
                    ON public."VendorPaymentReversals" TO vendorcheck_app;

                CREATE OR REPLACE FUNCTION public.check_vendor_payment() RETURNS trigger
                LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $pay$
                DECLARE
                    total numeric(22,0);
                    paid_sum numeric(22,0);
                    last_seq integer;
                    tgt_kind varchar(16);
                    tgt_amount numeric(22,0);
                    tgt_actor uuid;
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
                    IF NEW."Kind" = 'Payment' THEN
                        IF EXISTS (SELECT 1 FROM public."VendorPaymentReversals"
                                   WHERE "TenantId" = NEW."TenantId" AND "RunId" = NEW."RunId" AND "Status" = 'Pending') THEN
                            RAISE EXCEPTION 'Pending reversal blocks new payment' USING ERRCODE = '23514';
                        END IF;
                        IF paid_sum + NEW."Amount" > total THEN
                            RAISE EXCEPTION 'Payment exceeds payable total' USING ERRCODE = '23514';
                        END IF;
                    ELSIF NEW."Kind" = 'Reversal' THEN
                        SELECT "Kind", "Amount", "ActorId" INTO tgt_kind, tgt_amount, tgt_actor
                        FROM public."VendorPayments"
                        WHERE "TenantId" = NEW."TenantId" AND "RunId" = NEW."RunId" AND "Sequence" = NEW."ReversesSequence";
                        IF NOT FOUND OR tgt_kind <> 'Payment' OR NEW."Amount" <> -tgt_amount THEN
                            RAISE EXCEPTION 'Invalid reversal target or amount' USING ERRCODE = '23514';
                        END IF;
                        IF NEW."ActorId" = tgt_actor THEN
                            RAISE EXCEPTION 'Original recorder cannot approve reversal' USING ERRCODE = '23514';
                        END IF;
                        IF paid_sum + NEW."Amount" < 0 THEN
                            RAISE EXCEPTION 'Reversal produces negative paid sum' USING ERRCODE = '23514';
                        END IF;
                    END IF;
                    RETURN NEW;
                END;
                $pay$;
                REVOKE ALL ON FUNCTION public.check_vendor_payment() FROM PUBLIC;

                CREATE OR REPLACE FUNCTION public.check_vendor_payable_update() RETURNS trigger
                LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $payable$
                DECLARE
                    actual_sum numeric(22,0);
                BEGIN
                    IF NEW."PaidAmount" IS DISTINCT FROM OLD."PaidAmount" THEN
                        SELECT COALESCE(sum("Amount"), 0) INTO actual_sum
                        FROM public."VendorPayments"
                        WHERE "TenantId" = NEW."TenantId" AND "RunId" = NEW."RunId";
                        IF NEW."PaidAmount" <> actual_sum THEN
                            RAISE EXCEPTION 'Paid amount must match payment ledger' USING ERRCODE = '23514';
                        END IF;
                        IF NEW."PaidAmount" < OLD."PaidAmount" AND NEW."PaidAt" IS NOT NULL THEN
                            RAISE EXCEPTION 'Reopened payable must clear PaidAt' USING ERRCODE = '23514';
                        END IF;
                    ELSIF OLD."PaidAt" IS NOT NULL THEN
                        RAISE EXCEPTION 'Settled payable is immutable' USING ERRCODE = '23514';
                    END IF;
                    RETURN NEW;
                END;
                $payable$;
                REVOKE ALL ON FUNCTION public.check_vendor_payable_update() FROM PUBLIC;

                CREATE FUNCTION public.check_reversal_update() RETURNS trigger
                LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $rev$
                BEGIN
                    IF OLD."Status" <> 'Pending' THEN
                        RAISE EXCEPTION 'Resolved reversal request is immutable' USING ERRCODE = '23514';
                    END IF;
                    RETURN NEW;
                END;
                $rev$;
                REVOKE ALL ON FUNCTION public.check_reversal_update() FROM PUBLIC;
                CREATE TRIGGER validate_reversal_update BEFORE UPDATE ON public."VendorPaymentReversals"
                    FOR EACH ROW EXECUTE FUNCTION public.check_reversal_update();
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve payment reversal history.");
    }
}
