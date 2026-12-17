using System.Security.Cryptography;
using System.Text;

namespace Loomwork.Starter.Cms;

/// <summary>
/// Verifies a Loomwork webhook: X-CMS-Signature is "sha256=" + hex HMAC-SHA256 of "{X-CMS-Timestamp}.{raw body}".
/// </summary>
public static class WebhookSignature
{
    public static bool Verify(string body, string? timestamp, string? signature, string secret,
        DateTimeOffset now, int toleranceSeconds = 300)
    {
        if (string.IsNullOrEmpty(secret) || string.IsNullOrEmpty(signature)) return false;
        if (!long.TryParse(timestamp, out var ts)) return false;
        if (Math.Abs(now.ToUnixTimeSeconds() - ts) > toleranceSeconds) return false;
        var expected = Encoding.ASCII.GetBytes(Sign(body, ts, secret));
        var actual = Encoding.ASCII.GetBytes(signature);
        return CryptographicOperations.FixedTimeEquals(expected, actual);
    }

    public static string Sign(string body, long timestamp, string secret)
    {
        var mac = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes($"{timestamp}.{body}"));
        return "sha256=" + Convert.ToHexString(mac).ToLowerInvariant();
    }
}
