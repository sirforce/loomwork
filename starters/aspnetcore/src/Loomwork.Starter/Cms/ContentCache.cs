using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Primitives;

namespace Loomwork.Starter.Cms;

/// <summary>
/// In-memory cache for API data shared between pages (site settings, schema, route index, collections, media).
/// <see cref="Invalidate"/> drops everything; the revalidation webhook calls it.
/// </summary>
public sealed class ContentCache(IMemoryCache cache, StarterOptions options)
{
    private CancellationTokenSource _cts = new();

    /// <summary>The configured lifetime (<c>Starter:CacheSeconds</c>).</summary>
    public TimeSpan DefaultTtl => TimeSpan.FromSeconds(options.CacheSeconds);

    public Task<T> GetAsync<T>(string key, Func<Task<T>> factory, TimeSpan? ttl = null) =>
        GetAsync(key, factory, _ => ttl ?? DefaultTtl);

    /// <summary>As above, with a lifetime that depends on the value (site settings expire at the next banner change).</summary>
    public async Task<T> GetAsync<T>(string key, Func<Task<T>> factory, Func<T, TimeSpan> ttlFor)
    {
        if (cache.TryGetValue(key, out T? hit) && hit is not null) return hit;
        var token = _cts.Token;
        var value = await factory();
        var entry = new MemoryCacheEntryOptions { AbsoluteExpirationRelativeToNow = ttlFor(value) };
        entry.AddExpirationToken(new CancellationChangeToken(token));
        cache.Set(key, value, entry);
        return value;
    }

    public void Invalidate()
    {
        var old = Interlocked.Exchange(ref _cts, new CancellationTokenSource());
        old.Cancel();
        old.Dispose();
    }
}
