using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class PayableReminders : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "PayableReminders",
                table: "Users",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateOnly>(
                name: "ReminderAttemptDay",
                table: "Users",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "ReminderSentAt",
                table: "Users",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ReminderStatus",
                table: "Users",
                type: "character varying(12)",
                maxLength: 12,
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "payable_reminder_state",
                table: "Users",
                sql: "(NOT \"PayableReminders\" OR \"Role\" = 'Owner')\nAND ((\"ReminderAttemptDay\" IS NULL) = (\"ReminderStatus\" IS NULL))\nAND (\"ReminderStatus\" IS NULL OR \"ReminderStatus\" IN ('Sending','Sent','Failed'))\nAND (\"ReminderStatus\" <> 'Sent' OR \"ReminderSentAt\" IS NOT NULL)");
            migrationBuilder.Sql("""
                GRANT UPDATE ("PayableReminders", "ReminderAttemptDay", "ReminderStatus", "ReminderSentAt")
                    ON public."Users" TO vendorcheck_app;

                -- Only the migration owner can use this read policy inside the two functions.
                -- The application still cannot scan Users or read passwords across tenants.
                CREATE POLICY reminder_scan ON public."Users" FOR SELECT TO CURRENT_USER
                    USING (current_setting('vendorcheck.reminder_scan',true) = 'on' AND "PayableReminders");

                CREATE FUNCTION public.payable_reminder_tenants() RETURNS SETOF uuid
                LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
                AS $tenants$
                    SELECT DISTINCT "TenantId" FROM public."Users"
                    WHERE current_setting('vendorcheck.reminder_scan',true) = 'on' AND "PayableReminders"
                    AND "Role"='Owner' AND "WorkRole" IN ('Owner','Manager','Accountant')
                    AND NOT "IsBlocked" AND NOT "MustChangePassword"
                $tenants$;
                CREATE FUNCTION public.payable_reminder_recipients()
                RETURNS TABLE ("UserId" uuid, "Email" varchar)
                LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
                AS $recipients$
                    SELECT u."UserId", u."Email" FROM public."Users" u
                    JOIN public."Tenants" t ON t."TenantId" = u."TenantId"
                    WHERE current_setting('vendorcheck.reminder_scan',true) = 'on'
                      AND u."TenantId"=nullif(current_setting('vendorcheck.tenant_id',true),'')::uuid
                      AND u."PayableReminders" AND u."Role"='Owner'
                      AND u."WorkRole" IN ('Owner','Manager','Accountant')
                      AND NOT u."IsBlocked" AND NOT u."MustChangePassword" AND NOT t."IsBlocked"
                      AND (t."AccessUntil" IS NULL OR t."AccessUntil" >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
                $recipients$;
                REVOKE ALL ON FUNCTION public.payable_reminder_tenants(), public.payable_reminder_recipients() FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION public.payable_reminder_tenants(), public.payable_reminder_recipients() TO vendorcheck_app;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve email preferences and daily delivery state.");
    }
}
