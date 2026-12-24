using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using VendorCheck.Api.Data;
using Microsoft.AspNetCore.Mvc;

namespace VendorCheck.Api.Controllers;

[ApiController, AllowAnonymous]
[Route("api/health")]
public sealed class HealthController : ControllerBase
{
    [HttpGet]
    public IActionResult Get() => Ok(new { service = "VendorCheck", status = "ok" });

    [HttpGet("database")]
    public async Task<IActionResult> CheckDatabase([FromServices] VendorCheckDbContext db, CancellationToken token)
    {
        try
        {
            // Resolve each table under the application role without returning business data.
            await db.Database.ExecuteSqlRawAsync("""
                SELECT "TrialRequests"."ConsentVersion", "PlanPrices"."Amount", "SubscriptionOrders"."Status", "SubscriptionOrders"."NextCheckAt",
                    "SubscriptionReceipts"."Outcome", "SubscriptionReceipts"."ApiId", "SubscriptionReceipts"."BankReference",
                    "Users"."WorkRole", "Users"."PayableReminders", "Users"."ReminderAttemptDay",
                    "Users"."ReminderStatus", "Users"."ReminderSentAt", "ApprovalEvents"."State",
                    "Users"."Phone", "Users"."VerifiedRevision", "ReconciliationRuns"."ContractId",
                    "VendorContracts"."StartMonth", "ReconciliationRows"."NightRate", "VendorPayables"."DueDate", "VendorPayments"."Kind",
                    "VendorPaymentReversals"."Status", "DataProtectionKeys"."KeyId", "OtpChallenges"."ExpiresAt"
                FROM "ApprovalEvents", "AdminEvents", "Users", "Tenants", "Vendors", "VendorContracts",
                    "ReconciliationRuns", "ReconciliationRows", "VendorPayables", "VendorPayments",
                    "VendorPaymentReversals", "DataProtectionKeys", "OtpChallenges", "PlanPrices",
                    "SubscriptionOrders", "SubscriptionReceipts", "TrialRequests" LIMIT 0
                """, token);
            return Ok(new { status = "ok", database = LocalDatabase.IsCloud ? "cloud" : "vendorcheck" });
        }
        catch (NpgsqlException)
        {
            return StatusCode(503, new { status = "unavailable" });
        }
    }
}
