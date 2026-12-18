namespace VendorCheck.Api.Data;

public sealed class Tenant
{
    public Guid TenantId { get; set; }
    public required string Name { get; set; }
    public bool IsBlocked { get; set; }
    public DateOnly? AccessUntil { get; set; }
    public DateOnly? PurgeAfter { get; private set; }
    public string Plan { get; set; } = "Trial";
    public int Revision { get; set; }
}

public static class WorkRoles
{
    public static bool Valid(string? role) => role is "Owner" or "Reconciler" or "Manager" or "Accountant";
    public static bool CanPrepare(string role) => role is "Owner" or "Reconciler";
    public static bool CanApprove(string role) => role is "Owner" or "Manager";
    public static bool CanPay(string role) => role is "Owner" or "Accountant";
    public static bool CanManagePayable(string role) => role is "Owner" or "Manager" or "Accountant";
}

public sealed class AppUser
{
    public Guid UserId { get; set; }
    public Guid TenantId { get; set; }
    public required string Email { get; set; }
    public string? Phone { get; set; }
    public int? VerifiedRevision { get; set; }
    public string PasswordHash { get; set; } = "";
    public bool IsBlocked { get; set; }
    public string? MfaSecret { get; set; }
    public long? MfaLastStep { get; set; }
    public string? RecoveryHashes { get; set; }
    public bool MustChangePassword { get; set; }
    public int Revision { get; set; }
    public string Role { get; set; } = "Owner";
    public string WorkRole { get; set; } = "Owner";
    public bool PayableReminders { get; set; }
    public DateOnly? ReminderAttemptDay { get; set; }
    public string? ReminderStatus { get; set; }
    public DateTimeOffset? ReminderSentAt { get; set; }
    public DateTimeOffset CreatedAt { get; private set; }
}

public sealed class Vendor
{
    public Guid TenantId { get; set; }
    public Guid VendorId { get; set; }
    public bool IsArchived { get; set; }
    public required string Code { get; set; }
    public required string Name { get; set; }
}

public sealed class VendorContract
{
    public Guid TenantId { get; set; }
    public Guid VendorId { get; set; }
    public Guid ContractId { get; set; }
    public required string Code { get; set; }
    public DateOnly StartMonth { get; set; }
    public DateOnly EndMonth { get; set; }
    public long RegularRate { get; set; }
    public long OtRate { get; set; }
    public long HolidayRate { get; set; }
    public long NightRate { get; set; }
    public bool IsArchived { get; set; }
}

public sealed class ReconciliationRun
{
    public Guid TenantId { get; set; }
    public Guid RunId { get; set; }
    public Guid VendorId { get; set; }
    public Guid? ContractId { get; set; }
    public DateOnly Month { get; set; }
    public int Version { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public int Matched { get; set; }
    public int Changed { get; set; }
    public int MissingFactory { get; set; }
    public int MissingVendor { get; set; }
    public int Duplicate { get; set; }
    public int Paired { get; set; }
    public long? Higher { get; set; }
    public long? Lower { get; set; }
}

public sealed class ReconciliationRow
{
    public Guid TenantId { get; set; }
    public Guid RunId { get; set; }
    public required string Source { get; set; }
    public int RowNumber { get; set; }
    public required string WorkerCode { get; set; }
    public decimal Hours { get; set; }
    public decimal Ot { get; set; }
    public decimal Holiday { get; set; }
    public decimal Night { get; set; }
    public long? RegularRate { get; set; }
    public long? OtRate { get; set; }
    public long? HolidayRate { get; set; }
    public long? NightRate { get; set; }
    public long? Amount { get; set; }
}

public sealed class ApprovalEvent
{
    public Guid TenantId { get; set; }
    public Guid RunId { get; set; }
    public int Step { get; set; }
    public required string State { get; set; }
    public Guid ActorId { get; set; }
    public required string ActorEmail { get; set; }
    public required string WorkRole { get; set; }
    public decimal? Amount { get; set; }
    public string? Note { get; set; }
    public string? Reference { get; set; }
    public DateTimeOffset CreatedAt { get; private set; }
}

public sealed class VendorPayable
{
    public Guid TenantId { get; set; }
    public Guid RunId { get; set; }
    public decimal TotalAmount { get; set; }
    public decimal PaidAmount { get; set; }
    public DateOnly? DueDate { get; set; }
    public string? DueDateNote { get; set; }
    public string? DueDateByEmail { get; set; }
    public DateTimeOffset? DueDateUpdatedAt { get; set; }
    public DateTimeOffset ApprovedAt { get; set; }
    public DateTimeOffset? PaidAt { get; set; }
    public DateTimeOffset CreatedAt { get; private set; }
}

public sealed class VendorPayment
{
    public Guid TenantId { get; set; }
    public Guid RunId { get; set; }
    public int Sequence { get; set; }
    public string Kind { get; set; } = "Payment";
    public int? ReversesSequence { get; set; }
    public decimal Amount { get; set; }
    public DateOnly PaidDate { get; set; }
    public required string Reference { get; set; }
    public string? Note { get; set; }
    public Guid ActorId { get; set; }
    public required string ActorEmail { get; set; }
    public required string WorkRole { get; set; }
    public DateTimeOffset CreatedAt { get; private set; }
}

public sealed class VendorPaymentReversal
{
    public Guid TenantId { get; set; }
    public Guid ReversalId { get; set; } = Guid.NewGuid();
    public Guid RunId { get; set; }
    public int TargetSequence { get; set; }
    public decimal Amount { get; set; }
    public required string TargetReference { get; set; }
    public string Status { get; set; } = "Pending";
    public required string Reason { get; set; }
    public Guid RequestedById { get; set; }
    public required string RequestedByEmail { get; set; }
    public required string RequestedByRole { get; set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public Guid? ResolvedById { get; set; }
    public string? ResolvedByEmail { get; set; }
    public string? ResolvedByRole { get; set; }
    public string? DecisionNote { get; set; }
    public int? ReversalSequence { get; set; }
    public DateTimeOffset? ResolvedAt { get; set; }
}

public sealed class AdminEvent
{
    public Guid EventId { get; set; } = Guid.NewGuid();
    public Guid ActorId { get; set; }
    public Guid TenantId { get; set; }
    public Guid TargetId { get; set; }
    public required string Action { get; set; }
    public string? Reason { get; set; }
    public DateTimeOffset CreatedAt { get; private set; }
}

public sealed class DataProtectionKeyRow
{
    public required string KeyId { get; set; }
    public required string Xml { get; set; }
    public DateTimeOffset CreatedAt { get; private set; }
}

public sealed class OtpChallengeRow
{
    public Guid UserId { get; set; }
    public required string Purpose { get; set; }
    public required string ChallengeId { get; set; }
    public required string Channel { get; set; }
    public required string Destination { get; set; }
    public required byte[] ScopeHash { get; set; }
    public required byte[] CodeDigest { get; set; }
    public int Attempts { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset WindowStart { get; set; }
    public int WindowCount { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
