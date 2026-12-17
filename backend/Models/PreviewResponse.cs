namespace VendorCheck.Api.Models;

public sealed record PreviewResponse(
    int Matched,
    int Changed,
    int MissingFactory,
    int MissingVendor,
    int Duplicate,
    int Paired,
    string? Higher,
    string? Lower,
    string? Net);
