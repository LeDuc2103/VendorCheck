using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class SubscriptionBilling : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "PlanPrices",
                columns: table => new
                {
                    Plan = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                    Months = table.Column<int>(type: "integer", nullable: false),
                    Amount = table.Column<long>(type: "bigint", nullable: true),
                    Revision = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlanPrices", x => new { x.Plan, x.Months });
                    table.CheckConstraint("valid_subscription_price", "\"Plan\" IN ('Basic','Pro') AND \"Months\" IN (1,3,6,12)\nAND (\"Amount\" IS NULL OR \"Amount\" BETWEEN 1 AND 999999999999) AND \"Revision\" >= 0");
                });

            migrationBuilder.CreateTable(
                name: "SubscriptionOrders",
                columns: table => new
                {
                    Code = table.Column<string>(type: "character varying(19)", maxLength: 19, nullable: false),
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    BuyerId = table.Column<Guid>(type: "uuid", nullable: false),
                    TenantRevision = table.Column<int>(type: "integer", nullable: false),
                    Plan = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                    Months = table.Column<int>(type: "integer", nullable: false),
                    Amount = table.Column<long>(type: "bigint", nullable: false),
                    Bank = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    AccountNumber = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    Status = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ExpiresAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    PaidAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    AccessUntil = table.Column<DateOnly>(type: "date", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SubscriptionOrders", x => x.Code);
                    table.UniqueConstraint("AK_SubscriptionOrders_TenantId_Code", x => new { x.TenantId, x.Code });
                    table.CheckConstraint("valid_subscription_order", "\"Code\" ~ '^VCK[A-F0-9]{16}$' AND \"Amount\" BETWEEN 1 AND 999999999999\nAND \"ExpiresAt\" > \"CreatedAt\" AND \"Status\" IN ('Pending','Expired','Cancelled','Paid','Review')\nAND (\"Status\"='Paid') = (\"AccessUntil\" IS NOT NULL)\nAND (\"Status\"='Paid') = (\"PaidAt\" IS NOT NULL)");
                    table.ForeignKey(
                        name: "FK_SubscriptionOrders_PlanPrices_Plan_Months",
                        columns: x => new { x.Plan, x.Months },
                        principalTable: "PlanPrices",
                        principalColumns: new[] { "Plan", "Months" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_SubscriptionOrders_Tenants_TenantId",
                        column: x => x.TenantId,
                        principalTable: "Tenants",
                        principalColumn: "TenantId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "SubscriptionReceipts",
                columns: table => new
                {
                    TransactionId = table.Column<long>(type: "bigint", nullable: false),
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    Code = table.Column<string>(type: "character varying(19)", nullable: false),
                    Amount = table.Column<long>(type: "bigint", nullable: false),
                    TransferredAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ReceivedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Outcome = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    ReviewedBy = table.Column<Guid>(type: "uuid", nullable: true),
                    ReviewedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    Note = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SubscriptionReceipts", x => x.TransactionId);
                    table.CheckConstraint("valid_subscription_receipt", "\"TransactionId\" > 0 AND \"Amount\" > 0 AND \"Outcome\" IN ('Applied','AmountMismatch','Expired','Cancelled','Changed','Duplicate','Review','InvalidTime')\nAND ((\"ReviewedBy\" IS NULL AND \"ReviewedAt\" IS NULL AND \"Note\" IS NULL) OR\n     (\"ReviewedBy\" IS NOT NULL AND \"ReviewedAt\" IS NOT NULL AND \"Note\" IS NOT NULL\n      AND length(btrim(\"Note\")) >= 5 AND \"Outcome\" <> 'Applied'))");
                    table.ForeignKey(
                        name: "FK_SubscriptionReceipts_SubscriptionOrders_TenantId_Code",
                        columns: x => new { x.TenantId, x.Code },
                        principalTable: "SubscriptionOrders",
                        principalColumns: new[] { "TenantId", "Code" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_SubscriptionOrders_Plan_Months",
                table: "SubscriptionOrders",
                columns: new[] { "Plan", "Months" });

            migrationBuilder.CreateIndex(
                name: "IX_SubscriptionOrders_TenantId",
                table: "SubscriptionOrders",
                column: "TenantId",
                unique: true,
                filter: "\"Status\" = 'Pending'");

            migrationBuilder.CreateIndex(
                name: "IX_SubscriptionOrders_TenantId_CreatedAt",
                table: "SubscriptionOrders",
                columns: new[] { "TenantId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_SubscriptionReceipts_Code",
                table: "SubscriptionReceipts",
                column: "Code",
                unique: true,
                filter: "\"Outcome\" = 'Applied'");

            migrationBuilder.CreateIndex(
                name: "IX_SubscriptionReceipts_ReceivedAt",
                table: "SubscriptionReceipts",
                column: "ReceivedAt");

            migrationBuilder.CreateIndex(
                name: "IX_SubscriptionReceipts_TenantId_Code",
                table: "SubscriptionReceipts",
                columns: new[] { "TenantId", "Code" });
            migrationBuilder.Sql("""
                INSERT INTO public."PlanPrices" ("Plan","Months","Revision")
                    SELECT plan, months, 0 FROM unnest(ARRAY['Basic','Pro']) plan
                    CROSS JOIN unnest(ARRAY[1,3,6,12]) months;

                ALTER TABLE public."PlanPrices" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."PlanPrices" FORCE ROW LEVEL SECURITY;
                CREATE POLICY catalogue ON public."PlanPrices" FOR SELECT TO vendorcheck_app USING (true);
                CREATE POLICY price_admin ON public."PlanPrices" FOR UPDATE TO vendorcheck_app
                    USING ((SELECT public.is_console_admin()));
                GRANT SELECT, UPDATE ("Amount","Revision") ON public."PlanPrices" TO vendorcheck_app;

                ALTER TABLE public."SubscriptionOrders" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."SubscriptionOrders" FORCE ROW LEVEL SECURITY;
                CREATE POLICY orders_tenant ON public."SubscriptionOrders" TO vendorcheck_app
                    USING ("TenantId"=nullif(current_setting('vendorcheck.tenant_id',true),'')::uuid);
                CREATE POLICY orders_admin ON public."SubscriptionOrders" FOR SELECT TO vendorcheck_app
                    USING ((SELECT public.is_console_admin()));
                CREATE POLICY orders_lookup ON public."SubscriptionOrders" FOR SELECT TO vendorcheck_app
                    USING ("Code"=current_setting('vendorcheck.subscription_code',true));
                GRANT SELECT, INSERT, UPDATE ("Status","PaidAt","AccessUntil")
                    ON public."SubscriptionOrders" TO vendorcheck_app;

                ALTER TABLE public."SubscriptionReceipts" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."SubscriptionReceipts" FORCE ROW LEVEL SECURITY;
                CREATE POLICY receipts_admin ON public."SubscriptionReceipts" TO vendorcheck_app
                    USING ((SELECT public.is_console_admin()));
                CREATE POLICY receipts_lookup ON public."SubscriptionReceipts" FOR SELECT TO vendorcheck_app
                    USING ("TransactionId"=nullif(current_setting('vendorcheck.sepay_id',true),'')::bigint);
                CREATE POLICY receipts_webhook ON public."SubscriptionReceipts" FOR INSERT TO vendorcheck_app
                    WITH CHECK ("TenantId"=nullif(current_setting('vendorcheck.tenant_id',true),'')::uuid
                        AND "Code"=current_setting('vendorcheck.subscription_code',true)
                        AND "TransactionId"=nullif(current_setting('vendorcheck.sepay_id',true),'')::bigint);
                GRANT SELECT, INSERT, UPDATE ("ReviewedBy","ReviewedAt","Note")
                    ON public."SubscriptionReceipts" TO vendorcheck_app;
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve the subscription and payment ledger.");
    }
}
