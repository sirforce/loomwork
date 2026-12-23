namespace Loomwork.Starter.Cms;

/// <summary>Settings for the starter, read from environment variables (see .env.example).</summary>
public sealed class StarterOptions
{
    /// <summary>The API for server-to-server calls: LOOMWORK_API_INTERNAL_URL when set, else LOOMWORK_API_URL.</summary>
    public string ApiUrl { get; init; } = "";
    /// <summary>The API's public address (LOOMWORK_API_URL).</summary>
    public string PublicApiUrl { get; init; } = "";
    public string ReadToken { get; init; } = "";
    /// <summary>A write key: server-side draft preview only. Never rendered, never sent to a browser.</summary>
    public string? PreviewToken { get; init; }
    public string? PreviewSecret { get; init; }
    public string? WebhookSecret { get; init; }
    /// <summary>Public URL of this site. Empty means: use the base URL from the CMS site settings.</summary>
    public string? SiteUrl { get; init; }
    /// <summary>LOOMWORK_DEMO_LINKS: "Label|https://url,…" for the footer's More demos list.</summary>
    public string? DemoLinks { get; init; }
    public int CacheSeconds { get; init; } = 300;
    public int SeoFileCacheSeconds { get; init; } = 3600;
    public int PostsPerPage { get; init; } = 9;

    /// <summary>LOOMWORK_DEMO=true: demo banner, fictitious-content notices, "(Loomwork demo)" titles.</summary>
    public bool Demo { get; init; }
    /// <summary>
    /// LOOMWORK_FORM_FILES (upload, demo or off; spec 081): what a form's file fields do. Unset, a site takes files
    /// and a demo site (<see cref="Demo"/>) does not. LOOMWORK_DEMO_FILES=true keeps its meaning and wins: demo.
    /// </summary>
    public Loomwork.Starter.Forms.FormFiles FormFiles { get; init; }
    /// <summary>
    /// File fields show a real file picker, for demonstration: the chosen file is never posted (the input has no
    /// name) and nothing is sent for the field.
    /// </summary>
    public bool DemoFiles => FormFiles == Loomwork.Starter.Forms.FormFiles.Demo;
    /// <summary>Cloudflare Turnstile site key (public). Unset: no widget.</summary>
    public string? TurnstileSiteKey { get; init; }
    /// <summary>Sent with analytics events as the <c>site</c> property (for example "agency").</summary>
    public string? SiteId { get; init; }
    public Loomwork.Starter.Analytics.AnalyticsOptions Analytics { get; init; } = new();

    /// <summary>
    /// How many reverse-proxy hops sit in front of this site when reading <c>X-Forwarded-For</c>
    /// (<c>LOOMWORK_TRUSTED_PROXY_HOPS</c>, default 1). Used only when the connection remote address is missing.
    /// </summary>
    public int TrustedProxyHops { get; init; } = 1;
    /// <summary>When true, honour <c>CF-Connecting-IP</c> (<c>LOOMWORK_TRUST_CF_CONNECTING_IP</c>, default off).</summary>
    public bool TrustCfConnectingIp { get; init; }
    /// <summary>Optional override of the iframe video-host allowlist (<c>LOOMWORK_EMBED_HOSTS</c>).</summary>
    public string? EmbedHosts { get; init; }

    public bool PreviewEnabled => !string.IsNullOrEmpty(PreviewToken) && !string.IsNullOrEmpty(PreviewSecret);

    /// <summary>True when a secret still has the example placeholder (must be replaced before use).</summary>
    public static bool IsPlaceholderSecret(string? value) =>
        !string.IsNullOrWhiteSpace(value) && value.Contains("change-me", StringComparison.OrdinalIgnoreCase);

    public static StarterOptions From(IConfiguration c)
    {
        static string? Get(IConfiguration c, string key) => string.IsNullOrWhiteSpace(c[key]) ? null : c[key]!.Trim();
        static bool Flag(IConfiguration c, string key) => Get(c, key)?.ToLowerInvariant() is "true" or "1" or "yes";
        var hops = c.GetValue("LOOMWORK_TRUSTED_PROXY_HOPS", 1);
        return new StarterOptions
        {
            ApiUrl = (Get(c, "LOOMWORK_API_INTERNAL_URL") ?? Get(c, "LOOMWORK_API_URL") ?? "http://localhost:3960").TrimEnd('/'),
            PublicApiUrl = (Get(c, "LOOMWORK_API_URL") ?? "http://localhost:3960").TrimEnd('/'),
            ReadToken = Get(c, "LOOMWORK_READ_TOKEN") ?? "",
            PreviewToken = Get(c, "LOOMWORK_PREVIEW_TOKEN"),
            PreviewSecret = Get(c, "LOOMWORK_PREVIEW_SECRET"),
            WebhookSecret = Get(c, "LOOMWORK_WEBHOOK_SECRET"),
            SiteUrl = Get(c, "SITE_URL")?.TrimEnd('/'),
            DemoLinks = Get(c, "LOOMWORK_DEMO_LINKS"),
            CacheSeconds = c.GetValue("Starter:CacheSeconds", 300),
            SeoFileCacheSeconds = c.GetValue("Starter:SeoFileCacheSeconds", 3600),
            PostsPerPage = c.GetValue("Starter:PostsPerPage", 9),
            Demo = Flag(c, "LOOMWORK_DEMO"),
            FormFiles = Loomwork.Starter.Forms.FormFileRules.Mode(Flag(c, "LOOMWORK_DEMO_FILES"), Get(c, "LOOMWORK_FORM_FILES"), Flag(c, "LOOMWORK_DEMO")),
            TurnstileSiteKey = Get(c, "TURNSTILE_SITE_KEY"),
            SiteId = Get(c, "LOOMWORK_SITE_ID"),
            TrustedProxyHops = hops < 1 ? 1 : hops,
            TrustCfConnectingIp = Flag(c, "LOOMWORK_TRUST_CF_CONNECTING_IP"),
            EmbedHosts = Get(c, "LOOMWORK_EMBED_HOSTS"),
            Analytics = Loomwork.Starter.Analytics.AnalyticsOptions.From(c),
        };
    }
}

/// <summary>Loads KEY=value lines from a .env file into the process environment (existing variables win).</summary>
public static class DotEnv
{
    /// <summary>./.env, then (when running from source) the project's and starter's .env and the repo's .env.demo.</summary>
    public static string[] Candidates()
    {
        var list = new List<string> { Path.Combine(Directory.GetCurrentDirectory(), ".env") };
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "Loomwork.Starter.csproj"))) dir = dir.Parent;
        if (dir is not null)
        {
            list.Add(Path.Combine(dir.FullName, ".env"));                                   // src/Loomwork.Starter
            list.Add(Path.Combine(dir.FullName, "..", "..", ".env"));                       // starters/aspnetcore
            list.Add(Path.Combine(dir.FullName, "..", "..", "..", "..", ".env.demo"));      // repository root
        }
        return list.ToArray();
    }

    public static void Load(params string[] paths)
    {
        foreach (var path in paths)
        {
            if (!File.Exists(path)) continue;
            foreach (var raw in File.ReadAllLines(path))
            {
                var line = raw.Trim();
                if (line.Length == 0 || line.StartsWith('#')) continue;
                var eq = line.IndexOf('=');
                if (eq <= 0) continue;
                var key = line[..eq].Trim();
                var value = line[(eq + 1)..].Trim().Trim('"', '\'');
                if (Environment.GetEnvironmentVariable(key) is null) Environment.SetEnvironmentVariable(key, value);
            }
        }
    }
}
