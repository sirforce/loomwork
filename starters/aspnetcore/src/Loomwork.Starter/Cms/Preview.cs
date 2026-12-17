using Loomwork.Client;
using Microsoft.AspNetCore.DataProtection;

namespace Loomwork.Starter.Cms;

/// <summary>
/// The draft-mode cookie: an encrypted, time-limited token (ASP.NET Data Protection), so it can't be forged
/// by setting a cookie by hand. It carries no key; the write key stays in server configuration.
/// </summary>
public sealed class PreviewCookie(IDataProtectionProvider provider)
{
    public const string Name = "loomwork_preview";
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(1);
    private readonly ITimeLimitedDataProtector _protector =
        provider.CreateProtector("Loomwork.Starter.Preview").ToTimeLimitedDataProtector();

    public void Issue(HttpResponse response) =>
        response.Cookies.Append(Name, _protector.Protect("preview", Lifetime), new CookieOptions
        {
            HttpOnly = true,
            Secure = response.HttpContext.Request.IsHttps,
            SameSite = SameSiteMode.Lax,
            MaxAge = Lifetime,
            Path = "/",
        });

    public static void Clear(HttpResponse response) => response.Cookies.Delete(Name, new CookieOptions { Path = "/" });

    public bool IsValid(HttpRequest request)
    {
        if (!request.Cookies.TryGetValue(Name, out var value) || string.IsNullOrEmpty(value)) return false;
        try { return _protector.Unprotect(value) == "preview"; }
        catch (System.Security.Cryptography.CryptographicException) { return false; }
    }
}

/// <summary>Whether the current request is in draft mode (valid cookie and preview configured).</summary>
public sealed class PreviewState(IHttpContextAccessor accessor, PreviewCookie cookie, StarterOptions options)
{
    private bool? _active;

    public bool IsActive => _active ??=
        options.PreviewEnabled && accessor.HttpContext is { } ctx && cookie.IsValid(ctx.Request);
}

/// <summary>A second client that reads drafts with the write key. Server-side only.</summary>
public sealed class PreviewClient
{
    public PreviewClient(IHttpClientFactory factory, StarterOptions options)
    {
        if (!options.PreviewEnabled) return;
        Client = new LoomworkClient(factory.CreateClient("loomwork-preview"), new LoomworkOptions
        {
            BaseUrl = options.ApiUrl,
            Token = options.PreviewToken!,
            Preview = true,
        });
    }

    public LoomworkClient? Client { get; }
}
