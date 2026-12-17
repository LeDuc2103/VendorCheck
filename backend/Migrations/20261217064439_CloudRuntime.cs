using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace VendorCheck.Api.Migrations
{
    /// <inheritdoc />
    public partial class CloudRuntime : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "DataProtectionKeys",
                columns: table => new
                {
                    KeyId = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    Xml = table.Column<string>(type: "text", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "CURRENT_TIMESTAMP")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DataProtectionKeys", x => x.KeyId);
                });

            migrationBuilder.CreateTable(
                name: "OtpChallenges",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Purpose = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    ChallengeId = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    Channel = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                    Destination = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: false),
                    ScopeHash = table.Column<byte[]>(type: "bytea", nullable: false),
                    CodeDigest = table.Column<byte[]>(type: "bytea", nullable: false),
                    Attempts = table.Column<int>(type: "integer", nullable: false),
                    ExpiresAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    WindowStart = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    WindowCount = table.Column<int>(type: "integer", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OtpChallenges", x => new { x.UserId, x.Purpose });
                    table.CheckConstraint("otp_challenge_valid", "\"Purpose\" IN ('login','purge') AND \"Channel\" IN ('email','sms')\nAND \"Attempts\" BETWEEN 0 AND 5 AND \"WindowCount\" >= 0");
                });

            migrationBuilder.Sql("""
                ALTER TABLE public."DataProtectionKeys" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."DataProtectionKeys" FORCE ROW LEVEL SECURITY;
                CREATE POLICY app_keys ON public."DataProtectionKeys" TO vendorcheck_app
                    USING (true) WITH CHECK (true);
                GRANT SELECT, INSERT ON public."DataProtectionKeys" TO vendorcheck_app;

                ALTER TABLE public."OtpChallenges" ENABLE ROW LEVEL SECURITY;
                ALTER TABLE public."OtpChallenges" FORCE ROW LEVEL SECURITY;
                CREATE POLICY app_otp ON public."OtpChallenges" TO vendorcheck_app
                    USING (true) WITH CHECK (true);
                GRANT SELECT, INSERT, UPDATE, DELETE ON public."OtpChallenges" TO vendorcheck_app;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder) =>
            throw new NotSupportedException("Preserve cloud runtime tables.");
    }
}
