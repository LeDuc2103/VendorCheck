using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class SePayReconciliation : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "valid_subscription_receipt",
                table: "SubscriptionReceipts");

            migrationBuilder.AddColumn<Guid>(
                name: "ApiId",
                table: "SubscriptionReceipts",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "BankReference",
                table: "SubscriptionReceipts",
                type: "character varying(160)",
                maxLength: 160,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "NextCheckAt",
                table: "SubscriptionOrders",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_SubscriptionReceipts_ApiId",
                table: "SubscriptionReceipts",
                column: "ApiId",
                unique: true,
                filter: "\"ApiId\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_SubscriptionReceipts_Code_BankReference",
                table: "SubscriptionReceipts",
                columns: new[] { "Code", "BankReference" },
                filter: "\"BankReference\" IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "valid_subscription_receipt",
                table: "SubscriptionReceipts",
                sql: "((\"TransactionId\" > 0 AND \"ApiId\" IS NULL) OR (\"TransactionId\" < 0 AND \"ApiId\" IS NOT NULL))\nAND \"Amount\" > 0 AND \"Outcome\" IN ('Applied','AmountMismatch','Expired','Cancelled','Changed','Duplicate','Review','InvalidTime')\nAND ((\"ReviewedBy\" IS NULL AND \"ReviewedAt\" IS NULL AND \"Note\" IS NULL) OR\n     (\"ReviewedBy\" IS NOT NULL AND \"ReviewedAt\" IS NOT NULL AND \"Note\" IS NOT NULL\n      AND length(btrim(\"Note\")) >= 5 AND \"Outcome\" <> 'Applied'))");

            migrationBuilder.Sql("""
                -- Webhook ids stay positive. API-only ledger rows keep their UUID and
                -- use a separate negative key for the existing review endpoint.
                CREATE SEQUENCE public.subscription_api_receipt_id AS bigint
                    INCREMENT BY -1 MAXVALUE -1 START WITH -1 NO CYCLE;
                GRANT USAGE ON SEQUENCE public.subscription_api_receipt_id TO vendorcheck_app;
                GRANT UPDATE ("NextCheckAt") ON public."SubscriptionOrders" TO vendorcheck_app;
                ALTER POLICY receipts_lookup ON public."SubscriptionReceipts"
                    USING ("TransactionId"=nullif(current_setting('vendorcheck.sepay_id',true),'')::bigint
                        OR "ApiId"=nullif(current_setting('vendorcheck.sepay_uuid',true),'')::uuid
                        OR ("TenantId"=nullif(current_setting('vendorcheck.tenant_id',true),'')::uuid
                            AND "Code"=current_setting('vendorcheck.subscription_code',true)));
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve SePay receipt identity and review history.");
    }
}
