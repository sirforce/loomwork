using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Loomwork.Client;

/// <summary>
/// Visitor claims for members-only content. Your site signs its visitors in however it likes; to read restricted
/// content for one of them it signs a short-lived token that says which access tags the visitor holds, and sends
/// it beside its key (<see cref="LoomworkClient.WithVisitor"/>). Server side only: the signing secret must never
/// reach a browser.
/// </summary>
public static class VisitorClaims
{
    /// <summary>The header the token travels in.</summary>
    public const string Header = "X-Loomwork-Visitor-Claims";

    /// <summary>The longest a token may live: 15 minutes.</summary>
    public static readonly TimeSpan MaxLifetime = TimeSpan.FromMinutes(15);

    /// <summary>Sign claims for one visitor (HS256).</summary>
    /// <param name="secret">The environment's visitor signing secret (<c>lwv_…</c>).</param>
    /// <param name="audience">The environment's id, shown beside the secret.</param>
    /// <param name="subject">Your name for the visitor: an id, never anything private.</param>
    /// <param name="tags">The access tags the visitor holds.</param>
    /// <param name="lifetime">How long the token is good for; at most and by default 15 minutes.</param>
    /// <param name="now">For tests.</param>
    public static string Sign(string secret, string audience, string subject, IEnumerable<string> tags, TimeSpan? lifetime = null, DateTimeOffset? now = null)
    {
        if (string.IsNullOrEmpty(secret)) throw new ArgumentException("The signing secret is required", nameof(secret));
        if (string.IsNullOrEmpty(audience)) throw new ArgumentException("The audience (the environment id shown beside the secret) is required", nameof(audience));
        if (string.IsNullOrEmpty(subject)) throw new ArgumentException("The subject is required", nameof(subject));
        ArgumentNullException.ThrowIfNull(tags);
        var life = lifetime ?? MaxLifetime;
        var seconds = (long)life.TotalSeconds;
        if (seconds < 1 || life > MaxLifetime) throw new ArgumentOutOfRangeException(nameof(lifetime), "A token lives from one second to 15 minutes");
        var issued = (now ?? DateTimeOffset.UtcNow).ToUnixTimeSeconds();

        var header = Encode(Encoding.UTF8.GetBytes("{\"alg\":\"HS256\",\"typ\":\"JWT\"}"));
        var payload = Encode(JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, object>
        {
            ["sub"] = subject,
            ["access"] = tags.Distinct().ToArray(),
            ["aud"] = audience,
            ["iat"] = issued,
            ["exp"] = issued + seconds,
        }));
        var signature = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.ASCII.GetBytes($"{header}.{payload}"));
        return $"{header}.{payload}.{Encode(signature)}";
    }

    private static string Encode(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
