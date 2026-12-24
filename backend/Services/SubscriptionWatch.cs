using Npgsql;
using VendorCheck.Api.Data;

namespace VendorCheck.Api.Services;

// A notification is only a hint to reload with current authorization. Never cache
// payment or account data in the signal. A different instance can commit the webhook.
public sealed class SubscriptionWatch
{
    private readonly Dictionary<(Guid, string), HashSet<TaskCompletionSource>> listeners = new();

    public void Notify(Guid tenant, string code)
    {
        lock (listeners)
            if (listeners.TryGetValue((tenant, code), out var set))
                foreach (var listener in set) listener.TrySetResult();
    }

    public async Task<string> Wait(Guid tenant, string code, int revision, CancellationToken token)
    {
        var signal = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var key = (tenant, code);
        lock (listeners)
        {
            if (!listeners.TryGetValue(key, out var set)) listeners.Add(key, set = []);
            if (set.Count >= 4) return "busy";
            set.Add(signal);
        }
        try
        {
            var end = DateTimeOffset.UtcNow.AddSeconds(14);
            while (true)
            {
                var pending = await Pending(tenant, code, revision, token);
                if (pending == null) return "missing";
                if (pending == false || signal.Task.IsCompleted) return "changed";
                if (DateTimeOffset.UtcNow >= end) return "waiting";
                // No connection is held while waiting. The database check covers other replicas.
                await Task.WhenAny(signal.Task, Task.Delay(400, token));
                token.ThrowIfCancellationRequested();
                if (signal.Task.IsCompleted) return "changed";
            }
        }
        finally
        {
            lock (listeners)
            {
                var set = listeners[key];
                set.Remove(signal);
                if (set.Count == 0) listeners.Remove(key);
            }
        }
    }

    private static async Task<bool?> Pending(Guid tenant, string code, int revision, CancellationToken token)
    {
        // One round trip. The batch runs in an implicit transaction, so the tenant
        // setting is local to this read and is cleared before returning to the pool.
        await using var connection = new NpgsqlConnection(LocalDatabase.Connection());
        await connection.OpenAsync(token);
        await using var batch = new NpgsqlBatch(connection);
        var scope = new NpgsqlBatchCommand("SELECT set_config('vendorcheck.tenant_id', $1, true)");
        scope.Parameters.Add(new() { Value = tenant.ToString() });
        batch.BatchCommands.Add(scope);
        var query = new NpgsqlBatchCommand("""
            SELECT "Status"='Pending' AND "ExpiresAt">now() AND "TenantRevision"=$3
            FROM public."SubscriptionOrders" WHERE "TenantId"=$1 AND "Code"=$2
            """);
        query.Parameters.Add(new() { Value = tenant });
        query.Parameters.Add(new() { Value = code });
        query.Parameters.Add(new() { Value = revision });
        batch.BatchCommands.Add(query);
        await using var reader = await batch.ExecuteReaderAsync(token);
        await reader.NextResultAsync(token);
        return await reader.ReadAsync(token) ? reader.GetBoolean(0) : null;
    }
}
