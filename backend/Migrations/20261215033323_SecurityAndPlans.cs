using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class SecurityAndPlans : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "MfaLastStep",
                table: "Users",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "MfaSecret",
                table: "Users",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "RecoveryHashes",
                table: "Users",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Plan",
                table: "Tenants",
                type: "character varying(8)",
                maxLength: 8,
                nullable: false,
                defaultValue: "Trial");

            migrationBuilder.AddColumn<DateOnly>(
                name: "PurgeAfter",
                table: "Tenants",
                type: "date",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "admin_mfa_only",
                table: "Users",
                sql: " \"Role\" = 'Admin' OR (\"MfaSecret\" IS NULL AND \"MfaLastStep\" IS NULL AND \"RecoveryHashes\" IS NULL) ");

            migrationBuilder.AddCheckConstraint(
                name: "valid_plan",
                table: "Tenants",
                sql: "\"Plan\" IN ('Trial','Basic','Pro')");

            migrationBuilder.Sql("""
                GRANT UPDATE ("Plan") ON public."Tenants" TO vendorcheck_app;
                GRANT UPDATE ("MfaSecret","MfaLastStep","RecoveryHashes") ON public."Users" TO vendorcheck_app;

                CREATE FUNCTION public.set_purge_date() RETURNS trigger
                LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $date$
                BEGIN
                    NEW."PurgeAfter" := CASE WHEN NEW."AccessUntil" IS NULL THEN NULL ELSE
                        greatest(NEW."AccessUntil" + 1, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) + 90 END;
                    RETURN NEW;
                END
                $date$;
                CREATE TRIGGER retention_window BEFORE INSERT OR UPDATE OF "AccessUntil" ON public."Tenants"
                    FOR EACH ROW EXECUTE FUNCTION public.set_purge_date();
                CREATE POLICY initialize_retention ON public."Tenants" TO vendorcheck_owner USING (true);
                UPDATE public."Tenants" SET "AccessUntil" = "AccessUntil" WHERE "AccessUntil" IS NOT NULL;
                DROP POLICY initialize_retention ON public."Tenants";

                DROP POLICY managed_accounts ON public."Users";
                DROP POLICY managed_tenants ON public."Tenants";
                CREATE FUNCTION public.is_console_admin() RETURNS boolean
                LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $admin$
                    SELECT EXISTS (SELECT FROM public."Users"
                        WHERE "UserId" = nullif(current_setting('vendorcheck.admin_id',true),'')::uuid
                        AND "Email" = current_setting('vendorcheck.auth_email',true)
                        AND "Role"='Admin' AND NOT "IsBlocked" AND NOT "MustChangePassword"
                        AND "MfaSecret" IS NOT NULL AND "MfaLastStep" IS NOT NULL
                        AND "Revision"::text = current_setting('vendorcheck.admin_revision',true))
                $admin$;
                REVOKE ALL ON FUNCTION public.is_console_admin() FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION public.is_console_admin() TO vendorcheck_app;
                CREATE POLICY managed_accounts ON public."Users" TO vendorcheck_app
                    USING ((SELECT public.is_console_admin()));
                CREATE POLICY managed_tenants ON public."Tenants" TO vendorcheck_app
                    USING ((SELECT public.is_console_admin()));
                CREATE POLICY audit_admin ON public."AdminEvents" AS RESTRICTIVE TO vendorcheck_app
                    USING ((SELECT public.is_console_admin()));
                CREATE POLICY cleanup_scope ON public."Users" TO vendorcheck_owner
                    USING ("Role"='Owner' AND "TenantId"=nullif(current_setting('vendorcheck.tenant_id',true),'')::uuid);

                CREATE FUNCTION public.purge_expired_company(target uuid, expected_revision integer) RETURNS boolean
                LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $purge$
                BEGIN
                    IF NOT public.is_console_admin() OR target IS DISTINCT FROM
                        nullif(current_setting('vendorcheck.tenant_id',true),'')::uuid THEN RETURN false; END IF;
                    PERFORM 1 FROM public."Tenants" WHERE "TenantId"=target AND "Revision"=expected_revision
                        AND "PurgeAfter" <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                        AND "AccessUntil" < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date FOR UPDATE;
                    IF NOT FOUND OR EXISTS (SELECT FROM public."Users" WHERE "TenantId"=target AND "Role"='Admin')
                        THEN RETURN false; END IF;
                    DELETE FROM public."ReconciliationRows" WHERE "TenantId"=target;
                    DELETE FROM public."ReconciliationRuns" WHERE "TenantId"=target;
                    DELETE FROM public."Vendors" WHERE "TenantId"=target;
                    DELETE FROM public."Users" WHERE "TenantId"=target AND "Role"='Owner';
                    UPDATE public."AdminEvents" SET "Reason"=NULL WHERE "TenantId"=target AND "Reason" IS NOT NULL;
                    DELETE FROM public."Tenants" WHERE "TenantId"=target;
                    IF NOT FOUND THEN RAISE EXCEPTION 'Purge aborted'; END IF;
                    RETURN true;
                END
                $purge$;
                REVOKE ALL ON FUNCTION public.purge_expired_company(uuid,integer) FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION public.purge_expired_company(uuid,integer) TO vendorcheck_app;
                """);
        }

        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve authentication and retention settings.");
    }
}
