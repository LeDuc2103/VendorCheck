using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class AccountOwners : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Users",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    TenantId = table.Column<Guid>(type: "uuid", nullable: false),
                    Email = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: false),
                    PasswordHash = table.Column<string>(type: "text", nullable: false),
                    Role = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "CURRENT_TIMESTAMP")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Users", x => x.UserId);
                    table.CheckConstraint("user_owner", "\"Role\" = 'Owner'");
                    table.ForeignKey(
                        name: "FK_Users_Tenants_TenantId",
                        column: x => x.TenantId,
                        principalTable: "Tenants",
                        principalColumn: "TenantId",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Users_Email",
                table: "Users",
                column: "Email",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Users_TenantId",
                table: "Users",
                column: "TenantId");

            // Before login we can scope the lookup by email only. The server derives the tenant from that row.
            migrationBuilder.Sql("""
                ALTER TABLE public."Users" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."Users" FORCE ROW LEVEL SECURITY;
                CREATE POLICY account_scope ON public."Users"
                    USING ("Email" = current_setting('vendorcheck.auth_email', true))
                    WITH CHECK ("Email" = current_setting('vendorcheck.auth_email', true)
                        AND "TenantId" = NULLIF(current_setting('vendorcheck.tenant_id', true), '')::uuid);
                GRANT SELECT, INSERT ON public."Users" TO vendorcheck_app;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve accounts. Apply a forward migration instead.");
    }
}
