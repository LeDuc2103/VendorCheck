using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class VendorPricing : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "ContractId",
                table: "ReconciliationRuns",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "Holiday",
                table: "ReconciliationRows",
                type: "numeric",
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<long>(
                name: "HolidayRate",
                table: "ReconciliationRows",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "Night",
                table: "ReconciliationRows",
                type: "numeric",
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<long>(
                name: "NightRate",
                table: "ReconciliationRows",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "OtRate",
                table: "ReconciliationRows",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "RegularRate",
                table: "ReconciliationRows",
                type: "bigint",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "VendorContracts",
                columns: table => new
                {
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    VendorId = table.Column<Guid>(type: "uuid", nullable: false),
                    ContractId = table.Column<Guid>(type: "uuid", nullable: false),
                    Code = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    StartMonth = table.Column<DateOnly>(type: "date", nullable: false),
                    EndMonth = table.Column<DateOnly>(type: "date", nullable: false),
                    RegularRate = table.Column<long>(type: "bigint", nullable: false),
                    OtRate = table.Column<long>(type: "bigint", nullable: false),
                    HolidayRate = table.Column<long>(type: "bigint", nullable: false),
                    NightRate = table.Column<long>(type: "bigint", nullable: false),
                    IsArchived = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_VendorContracts", x => new { x.TenantId, x.VendorId, x.ContractId });
                    table.CheckConstraint("contract_months", "btrim(\"Code\") <> '' AND \"StartMonth\" <= \"EndMonth\"\nAND extract(day from \"StartMonth\") = 1 AND extract(day from \"EndMonth\") = 1");
                    table.CheckConstraint("contract_prices", "\"RegularRate\" BETWEEN 1 AND 999999999999 AND \"OtRate\" BETWEEN 1 AND 999999999999\nAND \"HolidayRate\" BETWEEN 1 AND 999999999999 AND \"NightRate\" BETWEEN 1 AND 999999999999");
                    table.ForeignKey(
                        name: "FK_VendorContracts_Vendors_TenantId_VendorId",
                        columns: x => new { x.TenantId, x.VendorId },
                        principalTable: "Vendors",
                        principalColumns: new[] { "TenantId", "VendorId" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ReconciliationRuns_TenantId_VendorId_ContractId",
                table: "ReconciliationRuns",
                columns: new[] { "TenantId", "VendorId", "ContractId" });

            migrationBuilder.AddCheckConstraint(
                name: "row_contract_fields",
                table: "ReconciliationRows",
                sql: "\"Holiday\" BETWEEN 0 AND 9999.99 AND \"Holiday\" = round(\"Holiday\", 2)\nAND \"Night\" BETWEEN 0 AND 9999.99 AND \"Night\" = round(\"Night\", 2)\nAND \"Night\" <= \"Hours\" + \"Ot\" + \"Holiday\"\nAND (\"Source\" = 'vendor' OR num_nonnulls(\"RegularRate\",\"OtRate\",\"HolidayRate\",\"NightRate\") = 0)\nAND (\"RegularRate\" IS NULL OR \"RegularRate\" BETWEEN 0 AND 999999999999)\nAND (\"OtRate\" IS NULL OR \"OtRate\" BETWEEN 0 AND 999999999999)\nAND (\"HolidayRate\" IS NULL OR \"HolidayRate\" BETWEEN 0 AND 999999999999)\nAND (\"NightRate\" IS NULL OR \"NightRate\" BETWEEN 0 AND 999999999999)");

            migrationBuilder.CreateIndex(
                name: "IX_VendorContracts_TenantId_VendorId_StartMonth",
                table: "VendorContracts",
                columns: new[] { "TenantId", "VendorId", "StartMonth" },
                unique: true,
                filter: "NOT \"IsArchived\"");

            migrationBuilder.AddForeignKey(
                name: "FK_ReconciliationRuns_VendorContracts_TenantId_VendorId_Contra~",
                table: "ReconciliationRuns",
                columns: new[] { "TenantId", "VendorId", "ContractId" },
                principalTable: "VendorContracts",
                principalColumns: new[] { "TenantId", "VendorId", "ContractId" },
                onDelete: ReferentialAction.Restrict);
            migrationBuilder.Sql("""
                ALTER TABLE public."VendorContracts" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."VendorContracts" FORCE ROW LEVEL SECURITY;
                CREATE POLICY tenant_scope ON public."VendorContracts"
                    USING ("TenantId" = nullif(current_setting('vendorcheck.tenant_id', true),'')::uuid);
                GRANT SELECT, INSERT, UPDATE ("IsArchived") ON public."VendorContracts" TO vendorcheck_app;

                CREATE FUNCTION public.validate_vendor_contract() RETURNS trigger
                LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $contract$
                BEGIN
                    IF NEW."IsArchived" THEN RETURN NEW; END IF;
                    PERFORM 1 FROM public."Vendors" WHERE "TenantId"=NEW."TenantId"
                        AND "VendorId"=NEW."VendorId" AND NOT "IsArchived" FOR UPDATE;
                    IF NOT FOUND THEN RAISE EXCEPTION 'Inactive vendor' USING ERRCODE='23503'; END IF;
                    IF EXISTS (SELECT FROM public."VendorContracts"
                       WHERE "TenantId"=NEW."TenantId" AND "VendorId"=NEW."VendorId"
                         AND NOT "IsArchived" AND "ContractId"<>NEW."ContractId"
                         AND "StartMonth"<=NEW."EndMonth" AND "EndMonth">=NEW."StartMonth")
                    THEN RAISE EXCEPTION 'Overlapping vendor rates' USING ERRCODE='23P01'; END IF;
                    RETURN NEW;
                END
                $contract$;
                REVOKE ALL ON FUNCTION public.validate_vendor_contract() FROM PUBLIC;
                CREATE TRIGGER validate_rates BEFORE INSERT OR UPDATE ON public."VendorContracts"
                    FOR EACH ROW EXECUTE FUNCTION public.validate_vendor_contract();
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve contract rates and reconciliation history.");
    }
}
