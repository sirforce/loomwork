namespace Loomwork.Starter.Cms;

/// <summary>Settings for the starter, read from environment variables (see .env.example).</summary>
public sealed class StarterOptions
{
    public string ApiUrl { get; init; } = "";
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
    /// <summary>Cloudflare Turnstile site key (public). Unset: no widget.</summary>
    public string? TurnstileSiteKey { get; init; }
    /// <summary>Sent with analytics events as the <c>site</c> property (for example "agency").</summary>
    public string? SiteId { get; init; }
    public Loomwork.Starter.Analytics.AnalyticsOptions Analytics { get; init; } = new();

    public bool PreviewEnabled => !string.IsNullOrEmpty(PreviewToken) && !string.IsNullOrEmpty(PreviewSecret);

    public static StarterOptions From(IConfiguration c)
    {
        static string? Get(IConfiguration c, string key) => string.IsNullOrWhiteSpace(c[key]) ? null : c[key]!.Trim();
        return new StarterOptions
        {
            ApiUrl = (Get(c, "LOOMWORK_API_URL") ?? "http://localhost:3960").TrimEnd('/'),
            ReadToken = Get(c, "LOOMWORK_READ_TOKEN") ?? "",
            PreviewToken = Get(c, "LOOMWORK_PREVIEW_TOKEN"),
            PreviewSecret = Get(c, "LOOMWORK_PREVIEW_SECRET"),
            WebhookSecret = Get(c, "LOOMWORK_WEBHOOK_SECRET"),
            SiteUrl = Get(c, "SITE_URL")?.TrimEnd('/'),
            DemoLinks = Get(c, "LOOMWORK_DEMO_LINKS"),
            CacheSeconds = c.GetValue("Starter:CacheSeconds", 300),
            SeoFileCacheSeconds = c.GetValue("Starter:SeoFileCacheSeconds", 3600),
            PostsPerPage = c.GetValue("Starter:PostsPerPage", 9),
            Demo = Get(c, "LOOMWORK_DEMO")?.ToLowerInvariant() is "true" or "1" or "yes",
            TurnstileSiteKey = Get(c, "TURNSTILE_SITE_KEY"),
            SiteId = Get(c, "LOOMWORK_SITE_ID"),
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
