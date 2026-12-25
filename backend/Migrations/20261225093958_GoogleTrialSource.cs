using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class GoogleTrialSource : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "valid_trial_request",
                table: "TrialRequests");

            migrationBuilder.AddCheckConstraint(
                name: "valid_trial_request",
                table: "TrialRequests",
                sql: "\"Status\" IN ('New','Contacted','Granted','Closed')\nAND (\"Status\"='Granted') = (\"TenantId\" IS NOT NULL)\nAND \"Interest\" IN ('Trial','Basic','Pro','Demo')\nAND \"Source\" IN ('direct','google','facebook','instagram','tiktok','chodev','linkedin','zalo')\nAND \"Email\"=lower(btrim(\"Email\")) AND length(\"Email\")>0 AND length(\"Phone\")>0\nAND length(btrim(\"Company\"))>0 AND length(btrim(\"Contact\"))>0 AND length(\"ConsentVersion\")>0");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "valid_trial_request",
                table: "TrialRequests");

            migrationBuilder.AddCheckConstraint(
                name: "valid_trial_request",
                table: "TrialRequests",
                sql: "\"Status\" IN ('New','Contacted','Granted','Closed')\nAND (\"Status\"='Granted') = (\"TenantId\" IS NOT NULL)\nAND \"Interest\" IN ('Trial','Basic','Pro','Demo')\nAND \"Source\" IN ('direct','facebook','instagram','tiktok','chodev','linkedin','zalo')\nAND \"Email\"=lower(btrim(\"Email\")) AND length(\"Email\")>0 AND length(\"Phone\")>0\nAND length(btrim(\"Company\"))>0 AND length(btrim(\"Contact\"))>0 AND length(\"ConsentVersion\")>0");
        }
    }
}
