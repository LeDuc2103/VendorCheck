using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class TrialRequests : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "TrialRequests",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Company = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    Contact = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Email = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: false),
                    Phone = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Source = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Interest = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    ConsentVersion = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    TenantId = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TrialRequests", x => x.Id);
                    table.CheckConstraint("valid_trial_request", "\"Status\" IN ('New','Contacted','Granted','Closed')\nAND (\"Status\"='Granted') = (\"TenantId\" IS NOT NULL)\nAND \"Interest\" IN ('Trial','Basic','Pro','Demo')\nAND \"Source\" IN ('direct','facebook','instagram','tiktok','chodev','linkedin','zalo')\nAND \"Email\"=lower(btrim(\"Email\")) AND length(\"Email\")>0 AND length(\"Phone\")>0\nAND length(btrim(\"Company\"))>0 AND length(btrim(\"Contact\"))>0 AND length(\"ConsentVersion\")>0");
                    table.ForeignKey(
                        name: "FK_TrialRequests_Tenants_TenantId",
                        column: x => x.TenantId,
                        principalTable: "Tenants",
                        principalColumn: "TenantId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_TrialRequests_CreatedAt",
                table: "TrialRequests",
                column: "CreatedAt");

            migrationBuilder.CreateIndex(
                name: "IX_TrialRequests_Email",
                table: "TrialRequests",
                column: "Email",
                unique: true,
                filter: "\"Status\" IN ('New','Contacted')");

            migrationBuilder.CreateIndex(
                name: "IX_TrialRequests_TenantId",
                table: "TrialRequests",
                column: "TenantId");

            migrationBuilder.Sql("""
                ALTER TABLE public."TrialRequests" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."TrialRequests" FORCE ROW LEVEL SECURITY;
                GRANT SELECT, INSERT, DELETE, UPDATE ("Status","TenantId")
                    ON public."TrialRequests" TO vendorcheck_app;
                CREATE POLICY trial_intake ON public."TrialRequests" FOR INSERT TO vendorcheck_app
                    WITH CHECK (current_setting('vendorcheck.trial_form',true)='on'
                        AND "Status"='New' AND "TenantId" IS NULL AND "ConsentVersion"='2026-12-24');
                CREATE POLICY trial_admin_read ON public."TrialRequests" FOR SELECT TO vendorcheck_app
                    USING ((SELECT public.is_console_admin()) OR
                        (current_setting('vendorcheck.trial_cleanup',true)='on' AND "CreatedAt"<=now()-interval '90 days'));
                CREATE POLICY trial_admin_update ON public."TrialRequests" FOR UPDATE TO vendorcheck_app
                    USING ((SELECT public.is_console_admin())) WITH CHECK ((SELECT public.is_console_admin()));
                CREATE POLICY trial_remove ON public."TrialRequests" FOR DELETE TO vendorcheck_app
                    USING ((SELECT public.is_console_admin()) OR
                        (current_setting('vendorcheck.trial_cleanup',true)='on' AND "CreatedAt"<=now()-interval '90 days'));
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
            => throw new NotSupportedException("Preserve trial enquiries and their consent records.");
    }
}
