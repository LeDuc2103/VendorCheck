using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class InitialVendorCheck : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $guard$
                BEGIN
                    IF current_database() <> 'vendorcheck' OR current_user <> 'vendorcheck_owner'
                        OR current_schema <> 'public' OR inet_server_port() <> 55432 THEN
                        RAISE EXCEPTION 'Expected VendorCheck local migration connection';
                    END IF;
                END
                $guard$;
                """);

            migrationBuilder.CreateTable(
                name: "Tenants",
                columns: table => new
                {
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Tenants", x => x.TenantId);
                    table.CheckConstraint("tenant_name", "btrim(\"Name\") <> ''");
                });

            migrationBuilder.CreateTable(
                name: "Vendors",
                columns: table => new
                {
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    VendorId = table.Column<Guid>(type: "uuid", nullable: false),
                    Code = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    Name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Vendors", x => new { x.TenantId, x.VendorId });
                    table.CheckConstraint("vendor_identity", "btrim(\"Name\") <> '' AND btrim(\"Code\") <> ''");
                    table.ForeignKey(
                        name: "FK_Vendors_Tenants_TenantId",
                        column: x => x.TenantId,
                        principalTable: "Tenants",
                        principalColumn: "TenantId",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "ReconciliationRuns",
                columns: table => new
                {
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    RunId = table.Column<Guid>(type: "uuid", nullable: false),
                    VendorId = table.Column<Guid>(type: "uuid", nullable: false),
                    Month = table.Column<DateOnly>(type: "date", nullable: false),
                    Version = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "CURRENT_TIMESTAMP"),
                    Matched = table.Column<int>(type: "integer", nullable: false),
                    Changed = table.Column<int>(type: "integer", nullable: false),
                    MissingFactory = table.Column<int>(type: "integer", nullable: false),
                    MissingVendor = table.Column<int>(type: "integer", nullable: false),
                    Duplicate = table.Column<int>(type: "integer", nullable: false),
                    Paired = table.Column<int>(type: "integer", nullable: false),
                    Higher = table.Column<long>(type: "bigint", nullable: true),
                    Lower = table.Column<long>(type: "bigint", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReconciliationRuns", x => new { x.TenantId, x.RunId });
                    table.CheckConstraint("run_amounts", "(\"Paired\" = 0 AND \"Higher\" IS NULL AND \"Lower\" IS NULL)\nOR (\"Paired\" > 0 AND \"Higher\" IS NOT NULL AND \"Lower\" IS NOT NULL AND \"Higher\" >= 0 AND \"Lower\" >= 0)");
                    table.CheckConstraint("run_counts", "\"Matched\" >= 0 AND \"Changed\" >= 0 AND \"MissingFactory\" >= 0 AND \"MissingVendor\" >= 0\nAND \"Duplicate\" >= 0 AND \"Paired\" >= 0 AND \"Paired\" <= \"Matched\" + \"Changed\"");
                    table.CheckConstraint("run_period", "extract(day from \"Month\") = 1 AND \"Version\" > 0");
                    table.ForeignKey(
                        name: "FK_ReconciliationRuns_Vendors_TenantId_VendorId",
                        columns: x => new { x.TenantId, x.VendorId },
                        principalTable: "Vendors",
                        principalColumns: new[] { "TenantId", "VendorId" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "ReconciliationRows",
                columns: table => new
                {
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    RunId = table.Column<Guid>(type: "uuid", nullable: false),
                    Source = table.Column<string>(type: "character varying(7)", maxLength: 7, nullable: false),
                    RowNumber = table.Column<int>(type: "integer", nullable: false),
                    WorkerCode = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: false),
                    Hours = table.Column<decimal>(type: "numeric", nullable: false),
                    Ot = table.Column<decimal>(type: "numeric", nullable: false),
                    Amount = table.Column<long>(type: "bigint", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReconciliationRows", x => new { x.TenantId, x.RunId, x.Source, x.RowNumber });
                    table.CheckConstraint("row_identity", "\"Source\" IN ('factory', 'vendor') AND \"RowNumber\" BETWEEN 2 AND 10001 AND btrim(\"WorkerCode\") <> ''");
                    table.CheckConstraint("row_values", "\"Hours\" BETWEEN 0 AND 9999.99 AND \"Hours\" = round(\"Hours\", 2)\nAND \"Ot\" BETWEEN 0 AND 9999.99 AND \"Ot\" = round(\"Ot\", 2)\nAND (\"Amount\" IS NULL OR \"Amount\" BETWEEN 0 AND 999999999999)");
                    table.ForeignKey(
                        name: "FK_ReconciliationRows_ReconciliationRuns_TenantId_RunId",
                        columns: x => new { x.TenantId, x.RunId },
                        principalTable: "ReconciliationRuns",
                        principalColumns: new[] { "TenantId", "RunId" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ReconciliationRuns_TenantId_VendorId_Month_Version",
                table: "ReconciliationRuns",
                columns: new[] { "TenantId", "VendorId", "Month", "Version" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Vendors_TenantId_Code",
                table: "Vendors",
                columns: new[] { "TenantId", "Code" },
                unique: true);

            foreach (var table in new[] { "Tenants", "Vendors", "ReconciliationRuns", "ReconciliationRows" })
            {
                migrationBuilder.Sql($"""
                    ALTER TABLE public."{table}" ENABLE ROW LEVEL SECURITY;
                    ALTER TABLE public."{table}" FORCE ROW LEVEL SECURITY;
                    CREATE POLICY tenant_scope ON public."{table}"
                        USING ("TenantId" = NULLIF(current_setting('vendorcheck.tenant_id', true), '')::uuid)
                        WITH CHECK ("TenantId" = NULLIF(current_setting('vendorcheck.tenant_id', true), '')::uuid);
                    GRANT SELECT, INSERT ON public."{table}" TO vendorcheck_app;
                    """);
            }

            // Serialize only inserts for the same tenant, vendor and calendar month.
            migrationBuilder.Sql("""
                CREATE FUNCTION public.assign_run_version() RETURNS trigger
                LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $version$
                BEGIN
                    IF NEW."Version" IS DISTINCT FROM 0 THEN
                        RAISE EXCEPTION 'Version is assigned by the database' USING ERRCODE = '23514';
                    END IF;
                    PERFORM pg_advisory_xact_lock(hashtextextended(
                        NEW."TenantId"::text || ':' || NEW."VendorId"::text || ':' ||
                        (NEW."Month" - DATE '2000-01-01')::text, 0));
                    SELECT coalesce(max(r."Version"), 0) + 1 INTO NEW."Version"
                    FROM public."ReconciliationRuns" r
                    WHERE r."TenantId" = NEW."TenantId" AND r."VendorId" = NEW."VendorId" AND r."Month" = NEW."Month";
                    RETURN NEW;
                END
                $version$;
                CREATE TRIGGER assign_run_version BEFORE INSERT ON public."ReconciliationRuns"
                    FOR EACH ROW EXECUTE FUNCTION public.assign_run_version();
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve history. Apply a forward migration instead.");
    }
}
