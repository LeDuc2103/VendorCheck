using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

// Runs only inside the local Windows API, never in Vercel or the isolated API tests.
public sealed class LocalReminderSchedule(IServiceScopeFactory scopes, ILogger<LocalReminderSchedule> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        DateOnly? lastRun = null;
        while (!stoppingToken.IsCancellationRequested)
        {
            var today = AccessScope.Today;
            if (DateTime.UtcNow.AddHours(7).Hour == 8 && lastRun != today)
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    var service = scope.ServiceProvider.GetRequiredService<PayableReminders>();
                    var result = await service.Dispatch(stoppingToken);
                    if (result != null)
                    {
                        lastRun = today;
                        logger.LogInformation("Nhắc công nợ · gửi {Sent}, lỗi {Failed}", result.Sent, result.Failed);
                    }
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                catch (Exception e)
                {
                    logger.LogWarning("Không chạy được lịch nhắc công nợ ({Type}).", e.GetType().Name);
                }
            }
            await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken);
        }
    }
}
