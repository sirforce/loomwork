using CommerceApi = Loomwork.Starter.Commerce.CommerceApi;
using Loomwork.Client;
using Loomwork.Starter.Analytics;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Commerce;
using Loomwork.Starter.Forms;
using Loomwork.Starter.Rendering;
using Loomwork.Starter.Security;
using Loomwork.Starter.Theming;
using Microsoft.AspNetCore.HttpOverrides;

// Local development: real environment variables win, then .env (current folder, project, starter folder),
// then the demo stack's .env.demo at the repository root (written by `pnpm demo`).
DotEnv.Load(DotEnv.Candidates());

var builder = WebApplication.CreateBuilder(args);
// Railway and similar hosts say which port to listen on in PORT.
if (Hosting.UrlsFromPort(Environment.GetEnvironmentVariable("PORT")) is { } urls) builder.WebHost.UseUrls(urls);
var options = StarterOptions.From(builder.Configuration);
if (StarterOptions.IsPlaceholderSecret(options.PreviewSecret) || StarterOptions.IsPlaceholderSecret(options.WebhookSecret))
    throw new InvalidOperationException(
        "LOOMWORK_PREVIEW_SECRET and LOOMWORK_WEBHOOK_SECRET must not contain \"change-me\": set a real secret, or leave the variable empty to turn the feature off.");
SafeHtml.Configure(SafeHtml.ParseHosts(options.EmbedHosts));
builder.Services.AddSingleton(options);

// Trust a known number of reverse-proxy hops so Connection.RemoteIpAddress is the visitor (VisitorIp).
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.ForwardLimit = options.TrustedProxyHops;
    // Accept X-Forwarded-* from any proxy in front (Railway, Caddy, …); hop count is the trust boundary.
#pragma warning disable ASPDEPR005 // KnownNetworks/KnownIPNetworks: clear both until net8 is dropped
    o.KnownNetworks.Clear();
#pragma warning restore ASPDEPR005
    o.KnownProxies.Clear();
});

// The published-content client: read key only.
builder.Services.AddTransient<ApiErrorCapture>();
builder.Services.AddLoomworkClient(o =>
{
    o.BaseUrl = options.ApiUrl;
    o.Token = options.ReadToken;
}).AddHttpMessageHandler<ApiErrorCapture>();
builder.Services.AddHttpClient<LoomworkRaw>();
builder.Services.AddHttpClient("loomwork-preview");
// Commerce (spec 057): the catalog, quotes, checkout and order status, with the read key, on the server only.
builder.Services.AddHttpClient<CommerceApi>(c => c.Timeout = TimeSpan.FromSeconds(20));
builder.Services.AddScoped<CommerceCatalog>();

builder.Services.AddMemoryCache();
builder.Services.AddHttpContextAccessor();
builder.Services.AddDataProtection();
builder.Services.AddSingleton<ContentCache>();
builder.Services.AddSingleton<PreviewCookie>();
builder.Services.AddSingleton<PreviewClient>();
builder.Services.AddScoped<PreviewState>();
builder.Services.AddScoped<CmsData>();
builder.Services.AddScoped<PageShell>();
builder.Services.AddScoped<SitePreparer>();
builder.Services.AddScoped<FormSubmitter>();
builder.Services.AddSingleton<FormStateProtector>();
builder.Services.AddSingleton<CspHeader>();

builder.Services.AddOutputCache(o =>
{
    o.AddBasePolicy(new CmsCachePolicy(TimeSpan.FromSeconds(options.CacheSeconds)));
    o.AddPolicy("seo-files", new CmsCachePolicy(TimeSpan.FromSeconds(options.SeoFileCacheSeconds), "seo-files"));
});
// One year and subdomains, like the JavaScript starters (the framework's default is 30 days, this host only).
builder.Services.AddHsts(o =>
{
    o.MaxAge = TimeSpan.FromDays(365);
    o.IncludeSubDomains = true;
});
builder.Services.AddRazorPages(o => o.Conventions.AddPageRoute("/Form", "/contact"));

var app = builder.Build();

app.UseForwardedHeaders();

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/error");
    app.UseHsts();
}

app.Use(async (ctx, next) =>
{
    ctx.Response.Headers.XContentTypeOptions = "nosniff";
    ctx.Response.Headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    ctx.Response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=(self)";
    // Built from configuration: 'self' plus Turnstile and the enabled analytics providers' hosts.
    // The cart page adds the sources of the payment providers the CMS enables (PayPal, Amazon Pay).
    ctx.Response.Headers.ContentSecurityPolicy = await ctx.RequestServices.GetRequiredService<CspHeader>().ForRequestAsync(ctx);
    await next(ctx);
});
app.UseStaticFiles(new StaticFileOptions
{
    // Theme fonts (spec 060, wwwroot/fonts): served as font/woff2, kept by browsers for 30 days.
    OnPrepareResponse = f =>
    {
        if (f.Context.Request.Path.StartsWithSegments("/fonts"))
            f.Context.Response.Headers.CacheControl = "public, max-age=2592000";
    },
});
app.UseMiddleware<RedirectMiddleware>();
app.UseRouting();
app.UseOutputCache();

app.MapGet("/healthz", () => Results.Text("ok"));
// Browsers and crawlers ask for /favicon.ico whatever the page says: send them to the site's logo (the page's own
// <link rel="icon">), or answer "nothing here" without an error.
app.MapGet("/favicon.ico", async (HttpContext ctx, CmsData cms) =>
{
    ctx.Response.Headers.CacheControl = "public, max-age=86400";
    return (await cms.SiteAsync(ctx.RequestAborted)).Logo is { Length: > 0 } logo && Uri.TryCreate(logo, UriKind.Absolute, out var u) && u.Scheme is "http" or "https"
        ? Results.Redirect(logo)
        : Results.NoContent();
});
app.MapSeoFiles();
app.MapPreview();
app.MapRevalidate();
app.MapConsent();
app.MapCommerce();
app.MapTheme();
app.MapRazorPages();

app.Run();

/// <summary>Entry point, visible to WebApplicationFactory in the tests.</summary>
public partial class Program;
