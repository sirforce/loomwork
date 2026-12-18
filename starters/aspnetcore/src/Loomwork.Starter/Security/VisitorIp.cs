using System.Net;
using System.Text.RegularExpressions;
using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Security;

/// <summary>
/// The visitor's IP for per-visitor limits on the CMS API. Derived from a source the platform controls
/// (the connection's remote address after forwarded-headers middleware, or the right-most
/// <c>X-Forwarded-For</c> entry after skipping <see cref="StarterOptions.TrustedProxyHops"/> − 1 hops),
/// never from a header the visitor can set. <c>CF-Connecting-IP</c> is used only when
/// <see cref="StarterOptions.TrustCfConnectingIp"/> is true.
/// </summary>
public static partial class VisitorIp
{
    public const string HeaderName = "X-Loomwork-Visitor-IP";

    /// <summary>One IP (or null), suitable for <c>X-Loomwork-Visitor-IP</c> and legacy <c>X-Forwarded-For</c>.</summary>
    public static string? For(HttpContext ctx, StarterOptions options)
    {
        if (options.TrustCfConnectingIp)
        {
            var cf = ctx.Request.Headers["CF-Connecting-IP"].FirstOrDefault()?.Trim();
            if (IsIp(cf)) return cf;
        }

        // Prefer the connection address: with UseForwardedHeaders and a known hop count this is the visitor.
        var remote = ctx.Connection.RemoteIpAddress;
        if (remote is not null)
        {
            if (remote.IsIPv4MappedToIPv6) remote = remote.MapToIPv4();
            var text = remote.ToString();
            if (IsIp(text)) return text;
        }

        return FromForwarded(ctx.Request.Headers["X-Forwarded-For"].ToString(), options.TrustedProxyHops);
    }

    /// <summary>
    /// The right-most entry after skipping <paramref name="trustedProxyHops"/> − 1 entries (those are proxies).
    /// With the default of 1 hop, that is the right-most value (appended by the only trusted proxy).
    /// </summary>
    public static string? FromForwarded(string? header, int trustedProxyHops)
    {
        if (string.IsNullOrWhiteSpace(header)) return null;
        var parts = header.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0) return null;
        var hops = Math.Max(1, trustedProxyHops);
        var index = parts.Length - hops;
        if (index < 0) index = 0;
        var candidate = parts[index];
        return IsIp(candidate) ? candidate : null;
    }

    public static bool IsIp(string? value) =>
        !string.IsNullOrWhiteSpace(value) && IPAddress.TryParse(value, out _) && IpText().IsMatch(value);

    /// <summary>Headers the site server sends on visitor-facing CMS calls (forms, commerce).</summary>
    public static IReadOnlyDictionary<string, string> ForwardHeaders(HttpContext ctx, StarterOptions options)
    {
        var out_ = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var ip = For(ctx, options);
        if (ip is not null)
        {
            out_[HeaderName] = ip;
            out_["X-Forwarded-For"] = ip;
        }
        var ua = ctx.Request.Headers.UserAgent.ToString();
        if (ua.Length > 0) out_["User-Agent"] = ua.Length > 500 ? ua[..500] : ua;
        return out_;
    }

    [GeneratedRegex(@"^[0-9a-fA-F:.]{3,45}$")] private static partial Regex IpText();
}
