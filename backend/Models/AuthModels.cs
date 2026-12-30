using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace VendorCheck.Api.Models;

public sealed class LoginRequest
{
    [Required, EmailAddress, MaxLength(254)]
    public required string Email { get; init; }
    internal string NormalizedEmail => Email.Trim().ToLowerInvariant();

    [Required, MaxLength(128)]
    public required string Password { get; init; }

    [MaxLength(6)]
    public string? Code { get; init; }

    [RegularExpression("^(email|sms)$")]
    public string? Channel { get; init; }

    [Length(32,32)]
    public string? ChallengeId { get; init; }

    [MinLength(15), MaxLength(128)]
    public string? NewPassword { get; init; }
}

public sealed record Account(Guid UserId, Guid TenantId, string Company, string Email, string Role,
    [property: JsonIgnore] int Revision, [property: JsonIgnore] int TenantRevision, DateOnly? AccessUntil, string Plan, string WorkRole)
{
    public bool RenewalOnly => AccessUntil < Data.AccessScope.Today;
    public int? DaysLeft => AccessUntil?.DayNumber - Data.AccessScope.Today.DayNumber;
}

public record LoginResult(int Status, Account? Account = null, object? Challenge = null, int RetryAfter = 0);
