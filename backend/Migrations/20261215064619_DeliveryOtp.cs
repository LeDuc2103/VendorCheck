using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class DeliveryOtp : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Phone",
                table: "Users",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "VerifiedRevision",
                table: "Users",
                type: "integer",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "user_phone",
                table: "Users",
                sql: " \"Phone\" IS NULL OR \"Phone\" ~ '^[+][1-9][0-9]{7,14}$' ");

            migrationBuilder.Sql("""
                GRANT UPDATE ("Phone", "VerifiedRevision") ON public."Users" TO vendorcheck_app;
                CREATE OR REPLACE FUNCTION public.is_console_admin() RETURNS boolean
                LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $admin$
                    SELECT EXISTS (SELECT FROM public."Users"
                        WHERE "UserId" = nullif(current_setting('vendorcheck.admin_id',true),'')::uuid
                        AND "Email" = current_setting('vendorcheck.auth_email',true)
                        AND "Role"='Admin' AND NOT "IsBlocked" AND NOT "MustChangePassword"
                        AND "VerifiedRevision" = "Revision"
                        AND "Revision"::text = current_setting('vendorcheck.admin_revision',true))
                $admin$;
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve account contacts and OTP requirements.");
    }
}
