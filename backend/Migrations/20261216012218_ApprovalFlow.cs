using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class ApprovalFlow : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "WorkRole",
                table: "Users",
                type: "character varying(16)",
                maxLength: 16,
                nullable: false,
                defaultValue: "Owner");

            migrationBuilder.CreateTable(
                name: "ApprovalEvents",
                columns: table => new
                {
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    RunId = table.Column<Guid>(type: "uuid", nullable: false),
                    Step = table.Column<int>(type: "integer", nullable: false),
                    State = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorEmail = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: false),
                    WorkRole = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(22,0)", precision: 22, scale: 0, nullable: true),
                    Note = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    Reference = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "clock_timestamp()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ApprovalEvents", x => new { x.TenantId, x.RunId, x.Step });
                    table.CheckConstraint("approval_event", "(\"Amount\" IS NULL OR \"Amount\" > 0)\nAND ((\"State\" IN ('Confirmed','Approved','Paid')) = (\"Amount\" IS NOT NULL))\nAND ((\"State\" = 'Paid') = (\"Reference\" IS NOT NULL))\nAND (\"Reference\" IS NULL OR length(btrim(\"Reference\")) > 0)\nAND (\n    (\"State\" = 'Pending' AND \"Step\" = 0 AND \"WorkRole\" IN ('Owner','Reconciler'))\n    OR (\"State\" = 'Returned' AND \"Step\" IN (1,2) AND \"Note\" IS NOT NULL AND length(btrim(\"Note\")) >= 5\n        AND \"WorkRole\" IN ('Owner','Manager'))\n    OR (\"State\" = 'Confirmed' AND \"Step\" = 1 AND \"WorkRole\" IN ('Owner','Reconciler'))\n    OR (\"State\" = 'Approved' AND \"Step\" = 2 AND \"WorkRole\" IN ('Owner','Manager'))\n    OR (\"State\" = 'Paid' AND \"Step\" = 3 AND \"WorkRole\" IN ('Owner','Accountant'))\n)");
                    table.ForeignKey(
                        name: "FK_ApprovalEvents_ReconciliationRuns_TenantId_RunId",
                        columns: x => new { x.TenantId, x.RunId },
                        principalTable: "ReconciliationRuns",
                        principalColumns: new[] { "TenantId", "RunId" },
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.AddCheckConstraint(
                name: "work_role",
                table: "Users",
                sql: " \"WorkRole\" IN ('Owner','Reconciler','Manager','Accountant') ");

            migrationBuilder.Sql("""
                ALTER TABLE public."ApprovalEvents" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."ApprovalEvents" FORCE ROW LEVEL SECURITY;
                CREATE POLICY tenant_scope ON public."ApprovalEvents"
                    USING ("TenantId" = nullif(current_setting('vendorcheck.tenant_id', true),'')::uuid);
                GRANT SELECT, INSERT ON public."ApprovalEvents" TO vendorcheck_app;
                GRANT UPDATE ("WorkRole") ON public."Users" TO vendorcheck_app;

                CREATE FUNCTION public.check_work_role() RETURNS trigger LANGUAGE plpgsql AS $role$
                BEGIN
                    IF NOT public.is_console_admin() OR OLD."Role" <> 'Owner'
                       OR NEW."Revision" <> OLD."Revision" + 1 THEN
                        RAISE EXCEPTION 'Unauthorized work role change' USING ERRCODE='42501';
                    END IF;
                    RETURN NEW;
                END;
                $role$;
                CREATE TRIGGER work_role_change BEFORE UPDATE OF "WorkRole" ON public."Users"
                    FOR EACH ROW WHEN (NEW."WorkRole" IS DISTINCT FROM OLD."WorkRole")
                    EXECUTE FUNCTION public.check_work_role();
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve approval and payment history.");
    }
}
