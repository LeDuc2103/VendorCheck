using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using VendorCheck.Api.Data;
using VendorCheck.Api.Models;
using VendorCheck.Api.Services;

namespace VendorCheck.Api.Controllers;

[ApiController, Authorize(Roles = "Owner")]
[Route("api/v1/reconciliations")]
public sealed class ReconciliationsController(ReconciliationService service, VendorCheckDbContext db) : ControllerBase
{
    private Guid TenantId => AuthController.Current(User).TenantId;

    [HttpGet]
    public async Task<IActionResult> List()
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(TenantId);
        return Ok(await History.Catalog(db, TenantId, false, AuthController.Current(User).UserId));
    }

    [HttpGet("costs")]
    public async Task<IActionResult> MonthlyCosts([FromQuery] DateOnly through, CancellationToken ct)
    {
        if (through == default || through.Day != 1) return BadRequest();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.SetTenant(TenantId);
        return Ok(await Costs.Read(db, TenantId, through, ct));
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(Guid id, [FromQuery] bool includeContract = false)
    {
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead);
        await db.SetTenant(TenantId);
        var detail = await History.Detail(db, TenantId, id, includeContract);
        return detail == null ? NotFound() : Ok(detail);
    }

    [HttpGet("compare/{before:guid}/{after:guid}")]
    public async Task<IActionResult> Compare(Guid before, Guid after)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(TenantId);
        var pair = await History.Comparison(db, TenantId, before, after);
        return pair == null ? NotFound() : Ok(pair);
    }

    [HttpPost("preview")]
    [RequestSizeLimit(10_000_000)]
    public IActionResult Preview(PreviewRequest input)
    {
        if (!WorkRoles.CanPrepare(AuthController.Current(User).WorkRole)) return Forbid();
        var error = ValidateInput(input);
        return error ?? Ok(service.Preview(input.Factory!, input.Vendor!));
    }

    [HttpPost]
    [RequestSizeLimit(10_000_000)]
    public async Task<IActionResult> Save([FromQuery] Guid vendorId, [FromQuery] DateOnly month, PreviewRequest input,
        [FromQuery] Guid? expectedContractId = null, [FromQuery] Guid? expectedLatestRunId = null)
    {
        var actor = AuthController.Current(User);
        if (!WorkRoles.CanPrepare(actor.WorkRole)) return Forbid();
        if (month == default || month.Day != 1) return BadRequest();
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.SetTenant(TenantId);
        if (await db.LockVendor(TenantId, vendorId) == null) return NotFound();
        var latest = await Approvals.Latest(db, TenantId, vendorId, month);
        if (latest.HasValue)
        {
            var state = await db.ApprovalEvents.Where(e => e.TenantId == TenantId && e.RunId == latest.Value)
                .OrderByDescending(e => e.Step).Select(e => e.State).FirstOrDefaultAsync();
            if (state is "Confirmed" or "Approved" or "Paid") return Conflict(new { code = "period_locked", state });
        }
        // Check the version displayed at submission while holding the same lock as approval.
        if (expectedLatestRunId.HasValue && expectedLatestRunId != (latest ?? Guid.Empty))
            return Conflict(new { code = "latest_changed" });
        var contract = await db.VendorContracts.AsNoTracking().SingleOrDefaultAsync(c => c.TenantId == TenantId &&
            c.VendorId == vendorId && !c.IsArchived && c.StartMonth <= month && month <= c.EndMonth);
        if (expectedContractId.HasValue && expectedContractId != (contract?.ContractId ?? Guid.Empty))
            return Conflict();
        var error = ValidateInput(input, separateAmounts: true);
        if (error != null) return error;
        var summary = service.Preview(input.Factory!, input.Vendor!);
        var run = new ReconciliationRun
        {
            TenantId = TenantId, RunId = Guid.NewGuid(), VendorId = vendorId, Month = month,
            ContractId = contract?.ContractId,
            Matched = summary.Matched, Changed = summary.Changed, MissingFactory = summary.MissingFactory,
            MissingVendor = summary.MissingVendor, Duplicate = summary.Duplicate, Paired = summary.Paired,
            Higher = summary.Higher == null ? null : long.Parse(summary.Higher),
            Lower = summary.Lower == null ? null : long.Parse(summary.Lower)
        };
        db.Add(run);
        db.Add(Approvals.Entry(actor, run.RunId, 0, "Pending"));
        var rows = History.ConvertRows(input.Factory!, "factory", run)
            .Concat(History.ConvertRows(input.Vendor!, "vendor", run)).ToArray();
        var review = contract == null ? null : ContractPricing.Calculate(contract, rows);
        await db.SaveChangesAsync();
        await History.InsertRows(db, run, rows);
        await tx.CommitAsync();
        return Ok(new { run.RunId, run.Version, summary, review });
    }

    private IActionResult? ValidateInput(PreviewRequest input, bool separateAmounts = false)
    {
        if (input.Factory is not { Length: > 0 and <= 10_000 } factory ||
            input.Vendor is not { Length: > 0 and <= 10_000 } vendor)
            return Problem(detail: "Mỗi bảng cần từ 1 đến 10.000 dòng.", statusCode: 400);

        bool compareMoney = factory[0]?.Amount is not null;
        if (PreviewRequest.ValidateRows(factory, compareMoney) is string leftError)
            ModelState.AddModelError("factory", leftError);
        else if (PreviewRequest.ValidateRows(vendor, separateAmounts ? vendor[0]?.Amount != null : compareMoney, supplier: true) is string rightError)
            ModelState.AddModelError("vendor", rightError);

        if (!ModelState.IsValid) return ValidationProblem(ModelState);
        return null;
    }
}
