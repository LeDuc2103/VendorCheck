using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class ManagedAccess : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "user_owner",
                table: "Users");

            migrationBuilder.AddColumn<bool>(
                name: "IsArchived",
                table: "Vendors",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "IsBlocked",
                table: "Users",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "MustChangePassword",
                table: "Users",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "Revision",
                table: "Users",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<DateOnly>(
                name: "AccessUntil",
                table: "Tenants",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsBlocked",
                table: "Tenants",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "Revision",
                table: "Tenants",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.CreateTable(
                name: "AdminEvents",
                columns: table => new
                {
                    EventId = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    TargetId = table.Column<Guid>(type: "uuid", nullable: false),
                    Action = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    Reason = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "CURRENT_TIMESTAMP")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AdminEvents", x => x.EventId);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Users_Role",
                table: "Users",
                column: "Role",
                unique: true,
                filter: "\"Role\" = 'Admin'");

            migrationBuilder.AddCheckConstraint(
                name: "user_role",
                table: "Users",
                sql: "\"Role\" IN ('Owner', 'Admin')");

            migrationBuilder.CreateIndex(
                name: "IX_AdminEvents_CreatedAt",
                table: "AdminEvents",
                column: "CreatedAt");

            migrationBuilder.Sql("""
                CREATE POLICY managed_tenants ON public."Tenants"
                    USING (nullif(current_setting('vendorcheck.admin_id', true), '') IS NOT NULL);
                CREATE POLICY managed_accounts ON public."Users"
                    USING (nullif(current_setting('vendorcheck.admin_id', true), '') IS NOT NULL);
                CREATE POLICY client_accounts_only ON public."Users" AS RESTRICTIVE
                    FOR INSERT TO vendorcheck_app WITH CHECK ("Role" = 'Owner');
                GRANT UPDATE ("IsBlocked", "AccessUntil", "Revision") ON public."Tenants" TO vendorcheck_app;
                GRANT UPDATE ("IsBlocked", "PasswordHash", "MustChangePassword", "Revision") ON public."Users" TO vendorcheck_app;
                GRANT UPDATE ("IsArchived") ON public."Vendors" TO vendorcheck_app;
                ALTER TABLE public."AdminEvents" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."AdminEvents" FORCE ROW LEVEL SECURITY;
                CREATE POLICY operator_events ON public."AdminEvents"
                    USING ("ActorId" = nullif(current_setting('vendorcheck.admin_id', true), '')::uuid);
                GRANT INSERT, SELECT ON public."AdminEvents" TO vendorcheck_app;
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve accounts and audit history.");
    }
}
