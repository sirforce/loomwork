using System.Text.Json;
using System.Text.Json.Nodes;
using Loomwork.Client;
using Loomwork.Starter.Analytics;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Demo;
using Loomwork.Starter.Forms;
using Loomwork.Starter.Rendering;
using Loomwork.Starter.Security;
using Microsoft.Extensions.Configuration;

namespace Loomwork.Starter.Tests;

/// <summary>Spec 052 for the starter: options, demo notices, analytics providers, consent, CSP and the privacy page.</summary>
public sealed class LaunchTests
{
    internal static IConfiguration Config(params (string Key, string? Value)[] values) =>
        new ConfigurationBuilder().AddInMemoryCollection(values.Select(v => new KeyValuePair<string, string?>(v.Key, v.Value))).Build();

    internal static StarterOptions Options(params (string Key, string? Value)[] values) =>
        StarterOptions.From(Config([("LOOMWORK_API_URL", "https://api.example.test"), ("LOOMWORK_READ_TOKEN", "cms_read_x"), .. values]));

    private static readonly SiteInfo Site = new() { Name = "Northlight Studio", BaseUrl = "https://northlight.example" };

    // ---------------------------------------------------------------- options

    [Fact]
    public void Reads_the_launch_settings_and_leaves_everything_off_by_default()
    {
        var off = Options();
        Assert.False(off.Demo);
        Assert.Null(off.TurnstileSiteKey);
        Assert.Null(off.SiteId);
        Assert.Empty(off.Analytics.Providers);

        var on = Options(("LOOMWORK_DEMO", "true"), ("TURNSTILE_SITE_KEY", "0x4AAA"), ("LOOMWORK_SITE_ID", "agency"));
        Assert.True(on.Demo);
        Assert.Equal("0x4AAA", on.TurnstileSiteKey);
        Assert.Equal("agency", on.SiteId);
        Assert.False(Options(("LOOMWORK_DEMO", "false")).Demo);
    }

    [Theory]
    [InlineData("8080", "http://0.0.0.0:8080")]
    [InlineData(null, null)]
    [InlineData("", null)]
    [InlineData("http", null)]
    [InlineData("70000", null)]
    public void Listens_on_PORT_when_the_host_sets_it(string? port, string? expected) =>
        Assert.Equal(expected, Hosting.UrlsFromPort(port));

    // ---------------------------------------------------------------- analytics providers

    [Fact]
    public void Selects_providers_from_their_settings()
    {
        var all = Options(("POSTHOG_KEY", "phc_abcdefgh12345"), ("GA4_MEASUREMENT_ID", "G-ABC1234"), ("GTM_CONTAINER_ID", "GTM-WXYZ12"),
            ("PLAUSIBLE_DOMAIN", "agency.loomwork.link")).Analytics;
        Assert.Equal(["posthog", "ga4", "gtm", "plausible"], all.Providers.Select(p => p.Id));
        Assert.Equal(PostHogProvider.DefaultHost, all.Get<PostHogProvider>()!.Host);
        Assert.Equal(PlausibleProvider.DefaultSrc, all.Get<PlausibleProvider>()!.Src);

        var posthogOnly = Options(("POSTHOG_KEY", "phc_abcdefgh12345"), ("POSTHOG_HOST", "https://eu.i.posthog.com")).Analytics;
        Assert.Equal(["posthog"], posthogOnly.Providers.Select(p => p.Id));
        Assert.Equal("https://eu-assets.i.posthog.com", posthogOnly.Get<PostHogProvider>()!.AssetsHost);
        Assert.False(posthogOnly.ConsentRequired);

        var selfHosted = Options(("PLAUSIBLE_DOMAIN", "example.com"), ("PLAUSIBLE_SRC", "https://stats.example.com/js/script.js")).Analytics;
        Assert.Equal("https://stats.example.com/js/script.js", selfHosted.Get<PlausibleProvider>()!.Src);
    }

    [Theory]
    [InlineData("GA4_MEASUREMENT_ID", "UA-12345")]
    [InlineData("GA4_MEASUREMENT_ID", "G-1234\"><script>")]
    [InlineData("GTM_CONTAINER_ID", "GTM-abc'")]
    [InlineData("POSTHOG_KEY", "phc_<script>")]
    [InlineData("PLAUSIBLE_DOMAIN", "example.com\"onload=")]
    public void Ignores_invalid_ids_rather_than_writing_them_into_pages(string key, string value) =>
        Assert.Empty(Options((key, value)).Analytics.Providers);

    [Fact]
    public void Rejects_a_posthog_host_that_isnt_an_http_url() =>
        Assert.Empty(Options(("POSTHOG_KEY", "phc_abcdefgh12345"), ("POSTHOG_HOST", "javascript:alert(1)")).Analytics.Providers);

    [Fact]
    public void Requires_consent_only_for_providers_that_set_cookies()
    {
        Assert.True(Options(("GA4_MEASUREMENT_ID", "G-ABC1234")).Analytics.ConsentRequired);
        Assert.True(Options(("GTM_CONTAINER_ID", "GTM-WXYZ12")).Analytics.ConsentRequired);
        Assert.False(Options(("POSTHOG_KEY", "phc_abcdefgh12345"), ("PLAUSIBLE_DOMAIN", "x.example")).Analytics.ConsentRequired);
    }

    [Fact]
    public void Writes_the_client_config_as_safe_json()
    {
        var o = Options(("POSTHOG_KEY", "phc_abcdefgh12345"), ("LOOMWORK_SITE_ID", "agency</script>"));
        var json = o.Analytics.ClientJson(o.SiteId);
        Assert.DoesNotContain("</script>", json);
        var node = JsonNode.Parse(json)!;
        Assert.Equal("agency</script>", (string?)node["site"]);
        Assert.Equal("phc_abcdefgh12345", (string?)node["providers"]!["posthog"]!["key"]);
        Assert.Equal("https://us.i.posthog.com", (string?)node["providers"]!["posthog"]!["host"]);
        Assert.False((bool)node["consentRequired"]!);
    }

    [Fact]
    public void The_analytics_script_sets_consent_defaults_to_denied_and_posthog_to_cookieless_mode()
    {
        var js = File.ReadAllText(Path.Combine(SampleSet.RepoRoot(), "starters/aspnetcore/src/Loomwork.Starter/wwwroot/js/analytics.js"));
        Assert.Contains("gtag('consent', 'default'", js);
        foreach (var storage in new[] { "ad_storage", "ad_user_data", "ad_personalization", "analytics_storage" })
            Assert.Matches($"{storage}: 'denied'", js);
        Assert.Contains("cookieless_mode: 'always'", js);
        Assert.Contains("persistence: 'memory'", js);
        Assert.Contains("person_profiles: 'identified_only'", js);
        Assert.Contains("capture_pageview: true", js);
        Assert.Contains("disable_session_recording: true", js);
        Assert.Contains("autocapture: false", js);
        Assert.Contains("register({ site: site })", js);
        // GA and GTM scripts are only requested from loadGoogle(), which runs after consent.
        var loadGoogle = js.IndexOf("function loadGoogle", StringComparison.Ordinal);
        Assert.True(js.IndexOf("googletagmanager.com/gtag/js", StringComparison.Ordinal) > loadGoogle);
        Assert.True(js.IndexOf("googletagmanager.com/gtm.js", StringComparison.Ordinal) > loadGoogle);
        Assert.Contains("if (consent() === 'accepted') loadGoogle();", js);
    }

    // ---------------------------------------------------------------- CSP

    [Fact]
    public void Builds_a_strict_csp_with_no_third_party_hosts_by_default()
    {
        var csp = ContentSecurityPolicy.Builder(Options());
        Assert.Equal(["'self'"], csp.Sources("script-src"));
        Assert.Equal(["'self'"], csp.Sources("connect-src"));
        // The only frames are the video players the rich-text sanitizer keeps (SafeHtml.DefaultEmbedHosts).
        Assert.Equal(["'self'", "https://www.youtube.com", "https://www.youtube-nocookie.com", "https://player.vimeo.com"], csp.Sources("frame-src"));
        Assert.Contains("object-src 'none'", csp.Build());
        Assert.Contains("frame-ancestors 'self'", csp.Build());
        Assert.DoesNotContain("unsafe-eval", csp.Build());
        Assert.DoesNotContain("'unsafe-inline'", string.Join(' ', csp.Sources("script-src")));
    }

    [Fact]
    public void Frame_src_allows_every_host_the_sanitizer_keeps_iframes_for()
    {
        foreach (var host in SafeHtml.DefaultEmbedHosts)
            Assert.Contains("https://" + host, ContentSecurityPolicy.Builder(Options()).Sources("frame-src"));
    }

    [Fact]
    public void Frame_src_follows_LOOMWORK_EMBED_HOSTS()
    {
        var csp = ContentSecurityPolicy.Builder(Options(("LOOMWORK_EMBED_HOSTS", " Player.Example.com , www.youtube.com ")));
        Assert.Equal(["'self'", "https://player.example.com", "https://www.youtube.com"], csp.Sources("frame-src"));
    }

    [Theory]
    [InlineData("player.example.com; script-src *")]
    [InlineData("https://player.example.com")]
    [InlineData("*")]
    [InlineData("player.example.com/path")]
    public void Frame_src_ignores_an_embed_host_that_is_not_a_plain_host_name(string value)
    {
        // Such an entry never matches an iframe in the sanitizer either (it compares the URL's host exactly).
        var csp = ContentSecurityPolicy.Builder(Options(("LOOMWORK_EMBED_HOSTS", value)));
        Assert.Equal(["'self'"], csp.Sources("frame-src"));
        Assert.DoesNotContain("script-src *", csp.Build());
    }

    [Theory]
    [InlineData("TURNSTILE_SITE_KEY", "0x4AAA", "script-src", "https://challenges.cloudflare.com")]
    [InlineData("TURNSTILE_SITE_KEY", "0x4AAA", "frame-src", "https://challenges.cloudflare.com")]
    [InlineData("POSTHOG_KEY", "phc_abcdefgh12345", "script-src", "https://us-assets.i.posthog.com")]
    [InlineData("POSTHOG_KEY", "phc_abcdefgh12345", "connect-src", "https://us.i.posthog.com")]
    [InlineData("GA4_MEASUREMENT_ID", "G-ABC1234", "script-src", "https://*.googletagmanager.com")]
    [InlineData("GA4_MEASUREMENT_ID", "G-ABC1234", "connect-src", "https://*.google-analytics.com")]
    [InlineData("GTM_CONTAINER_ID", "GTM-WXYZ12", "script-src", "https://www.googletagmanager.com")]
    [InlineData("GTM_CONTAINER_ID", "GTM-WXYZ12", "frame-src", "https://www.googletagmanager.com")]
    [InlineData("PLAUSIBLE_DOMAIN", "x.example", "script-src", "https://plausible.io")]
    [InlineData("PLAUSIBLE_DOMAIN", "x.example", "connect-src", "https://plausible.io")]
    public void Adds_each_enabled_providers_hosts_to_the_csp(string key, string value, string directive, string host)
    {
        Assert.Contains(host, ContentSecurityPolicy.Builder(Options((key, value))).Sources(directive));
        Assert.DoesNotContain(host, ContentSecurityPolicy.Builder(Options()).Sources(directive));
    }

    [Fact]
    public void Posthog_hosts_follow_a_custom_host()
    {
        var csp = ContentSecurityPolicy.Builder(Options(("POSTHOG_KEY", "phc_abcdefgh12345"), ("POSTHOG_HOST", "https://ph.example.com")));
        Assert.Contains("https://ph.example.com", csp.Sources("script-src"));
        Assert.Contains("https://ph.example.com", csp.Sources("connect-src"));
    }

    // ---------------------------------------------------------------- demo notices

    [Fact]
    public void The_demo_bar_is_compact_and_has_the_exact_wording()
    {
        var html = DemoNotices.Banner("Northlight Studio");
        Assert.Contains("role=\"note\"", html);
        Assert.Contains("class=\"demo-bar\"", html);
        Assert.Equal(
            "DEMO · Northlight Studio is a fictional business. Nothing here is real or for sale. · Built with Loomwork →",
            System.Text.RegularExpressions.Regex.Replace(html, "<[^>]+>", ""));
        Assert.Contains("href=\"https://www.loomwork.link\"", html);
        Assert.DoesNotContain("button", html);
        Assert.Contains("&amp;", DemoNotices.Banner("Ember & Oak"));
    }

    [Fact]
    public void The_sample_badge_links_to_loomwork_and_is_hidden_in_print()
    {
        var html = DemoNotices.SampleBadge();
        Assert.Contains("class=\"sample-badge\"", html);
        Assert.Contains("SAMPLE SITE", html);
        Assert.Contains("href=\"https://www.loomwork.link\"", html);
    }

    [Fact]
    public void More_demos_leave_out_this_site_by_site_id_or_name_whatever_SITE_URL_is()
    {
        // A local copy: SITE_URL is localhost, so the host can't match
        var byId = DemoNotices.DemoLinks(null, "http://localhost:4505", siteId: "agency");
        Assert.Equal(6, byId.Count);
        Assert.DoesNotContain(byId, d => d.Url.Contains("agency."));
        var byName = DemoNotices.DemoLinks(null, "http://localhost:4505", siteName: "Northlight Studio");
        Assert.DoesNotContain(byName, d => d.Label == "Northlight Studio");
        Assert.DoesNotContain(DemoNotices.DemoLinks(null, null, siteName: "Volta"), d => d.Label == "Volta One");
        Assert.DoesNotContain(DemoNotices.DemoLinks(null, null, siteName: "Ember & Oak Coffee"), d => d.Label == "Ember & Oak");
        Assert.Equal(7, DemoNotices.DemoLinks(null, null, siteName: "Loomwork").Count);
        // The configured list too
        Assert.Equal(new[] { ("Blog", "https://blog.example.com") }, DemoNotices.DemoLinks("Shop|https://shop.example.com, Blog|https://blog.example.com", null, siteId: "shop"));
    }

    [Fact]
    public void More_demos_come_from_the_env_list_or_default_to_the_showcase_minus_this_site()
    {
        var custom = DemoNotices.DemoLinks("Shop|https://shop.example.com, Blog|https://blog.example.com", "https://agency.loomwork.link");
        Assert.Equal(new[] { ("Shop", "https://shop.example.com"), ("Blog", "https://blog.example.com") }, custom);
        var defaults = DemoNotices.DemoLinks(null, "https://agency.loomwork.link");
        Assert.Equal(6, defaults.Count);
        Assert.DoesNotContain(defaults, d => d.Url.Contains("agency."));
        Assert.Contains(("Halcyon Hart", "https://dj.loomwork.link"), defaults);
        Assert.Contains(("Volta One", "https://launch.loomwork.link"), defaults);
        Assert.Empty(DemoNotices.DemoLinks("garbage, |nourl, x|javascript:alert(1)", null));
    }

    [Fact]
    public void Demo_titles_end_with_loomwork_demo_and_the_organization_is_called_fictitious()
    {
        var seo = new SeoBlock
        {
            Title = "Work | Northlight Studio",
            OpenGraph = new OpenGraph { Title = "Work | Northlight Studio" },
            Twitter = new TwitterCard { Title = "Work" },
            JsonLd =
            [
                JsonSerializer.SerializeToElement(new Dictionary<string, object> { ["@type"] = "WebSite", ["name"] = "Northlight Studio" }),
                JsonSerializer.SerializeToElement(new Dictionary<string, object>
                    { ["@type"] = "Organization", ["@id"] = "https://northlight.example/#organization", ["description"] = "A design studio." }),
            ],
        };
        var demo = DemoNotices.Apply(seo, Site, "https://agency.loomwork.link");
        Assert.Equal("Work | Northlight Studio (Loomwork demo)", demo.Title);
        Assert.Equal("Work | Northlight Studio (Loomwork demo)", demo.OpenGraph!.Title);
        Assert.Equal("Work (Loomwork demo)", demo.Twitter!.Title);
        Assert.Equal(2, demo.JsonLd!.Count);
        Assert.Contains("fictitious business", demo.JsonLd[1].GetProperty("description").GetString());
        Assert.Equal("Work | Northlight Studio (Loomwork demo)", DemoNotices.Apply(demo, Site, "").Title);
    }

    [Fact]
    public void Adds_an_organization_node_when_a_page_has_none()
    {
        var seo = SeoDefaults.For(Site, "https://agency.loomwork.link", "", "/journal", "Journal", null, "en");
        var demo = DemoNotices.Apply(seo, Site, "https://agency.loomwork.link");
        var org = demo.JsonLd!.Single(n => n.GetProperty("@type").GetString() == "Organization");
        Assert.Equal("https://agency.loomwork.link/#organization", org.GetProperty("@id").GetString());
        Assert.StartsWith("Northlight Studio is a fictitious business", org.GetProperty("description").GetString());
    }

    [Theory]
    [InlineData("Book a table", "/reservations", true)]
    [InlineData("Order now", "/shop/geisha", true)]
    [InlineData("Start free trial", "/signup", true)]
    [InlineData("Apply", "/careers/designer", true)]
    [InlineData("Add to cart", "#", false)]
    [InlineData("See our work", "/work", false)]
    [InlineData("Start a project", "/contact", false)]
    [InlineData("Read the FAQ", "/faq", false)]
    [InlineData("Email us", "mailto:hello@northlight.example", false)]
    [InlineData("Details", "/checkout", true)]
    public void Knows_which_buttons_would_buy_book_or_sign_up(string label, string url, bool expected) =>
        Assert.Equal(expected, DemoNotices.IsTransaction(label, url));

    [Fact]
    public void Marks_northlights_services_jobs_and_case_studies_as_fictitious()
    {
        var set = SampleSet.Load("northlight-studio");
        Assert.True(DemoNotices.IsActionable("services"));
        Assert.True(DemoNotices.IsActionable("careers"));
        Assert.True(DemoNotices.IsActionable("case-study"));
        Assert.False(DemoNotices.IsActionable("team"));
        Assert.False(DemoNotices.IsActionable("faqs", new JsonObject { ["question"] = "Q?" }));
        Assert.True(DemoNotices.IsActionable("pricing_table"));
        Assert.True(DemoNotices.IsActionable("feature_grid", new JsonObject { ["items"] = new JsonArray(new JsonObject { ["price"] = "$9" }) }));

        var ctx = new RenderContext { Schema = set.Schema, Locale = "en", Demo = true };
        foreach (var item in set.Items.Where(i => i.Collection is "services" or "careers"))
        {
            var html = PageRenderer.Render((JsonObject)item.Fields.DeepClone(), set.Schema.Collection(item.Collection), "x", ctx, "item");
            Assert.Contains(DemoNotices.InlineText, html);
        }
        var plain = set.Items.First(i => i.Collection == "services");
        Assert.DoesNotContain(DemoNotices.InlineText,
            PageRenderer.Render((JsonObject)plain.Fields.DeepClone(), set.Schema.Collection("services"), "x", set.Context(), "item"));
    }

    [Fact]
    public async Task Case_studies_carry_the_note_and_contact_pages_link_to_the_contact_form()
    {
        var set = SampleSet.Load("northlight-studio");
        var ctx = new RenderContext { Schema = set.Schema, Locale = "en", Demo = true };
        var study = set.Pages.First(p => p.PageType == "case-study");
        Assert.Contains(DemoNotices.InlineText, PageRenderer.Render(await set.ExpandedFields(study), set.Schema.PageType("case-study"), study.Title, ctx));

        var contact = set.Pages.Single(p => p.PageType == "contact-page");
        var html = PageRenderer.Render(await set.ExpandedFields(contact), set.Schema.PageType("contact-page"), contact.Title, set.Context());
        Assert.DoesNotContain("mailto:\" ", html);
        Assert.DoesNotContain("enctype=\"text/plain\"", html);
        Assert.Contains("href=\"/contact\"", html);
        var withForm = PageRenderer.Render(await set.ExpandedFields(contact), set.Schema.PageType("contact-page"), contact.Title,
            new RenderContext { Schema = set.Schema, Locale = "en", ContactFormHtml = "<form id=\"x\"></form>" });
        Assert.Contains("<form id=\"x\"></form>", withForm);
    }

    [Fact]
    public void On_demos_transaction_buttons_lead_to_the_demo_page()
    {
        var ctx = new RenderContext { Demo = true };
        Assert.Equal("/demo", ctx.ActionHref("Book a table", "/reservations"));
        Assert.Equal("/contact", ctx.ActionHref("Start a project", "/contact"));
        Assert.Equal("/reservations", new RenderContext().ActionHref("Book a table", "/reservations"));
        var html = SectionRenderer.Render(new JsonObject
        {
            ["type"] = "cta_banner",
            ["fields"] = new JsonObject { ["heading"] = "Hungry?", ["button_label"] = "Reserve a table", ["button_url"] = "/book" },
        }, null, ctx);
        Assert.Contains("href=\"/demo\"", html);
    }

    // ---------------------------------------------------------------- privacy page

    [Fact]
    public void The_privacy_page_lists_only_the_enabled_providers()
    {
        var posthog = SitePages.Privacy(Site, Options(("LOOMWORK_DEMO", "true"), ("POSTHOG_KEY", "phc_abcdefgh12345"), ("TURNSTILE_SITE_KEY", "0x4")), "/privacy");
        Assert.Contains("PostHog", posthog);
        Assert.DoesNotContain("Google Analytics", posthog);
        Assert.DoesNotContain("Plausible", posthog);
        Assert.Contains("Cloudflare Turnstile", posthog);
        Assert.Contains("No tracking cookies", posthog);
        Assert.DoesNotContain("data-consent-form", posthog);

        var ga = SitePages.Privacy(Site, Options(("GA4_MEASUREMENT_ID", "G-ABC1234")), "/privacy");
        Assert.Contains("Google Analytics", ga);
        Assert.DoesNotContain("PostHog", ga);
        Assert.DoesNotContain("Turnstile", ga);
        Assert.Contains("data-consent-form", ga);
        Assert.Contains("only after you accept", ga);

        var none = SitePages.Privacy(Site, Options(), "/privacy");
        Assert.DoesNotContain("Analytics:", none);
    }

    [Fact]
    public void The_privacy_page_covers_storage_cookies_retention_and_contact()
    {
        var demo = Html.StripTags(SitePages.Privacy(Site, Options(("LOOMWORK_DEMO", "true"), ("POSTHOG_KEY", "phc_abcdefgh12345")), "/privacy"));
        foreach (var text in new[]
        {
            "stored in the site's content management system, Loomwork, and emailed to the Loomwork team",
            "No advertising trackers", "We never sell", "strictly necessary cookie", "up to 12 months",
            "info@loomwork.link", "Brent Ferree, for the Loomwork project", "Northlight Studio is a fictitious business",
            "without cookies or browser storage", "one-way hash of your IP address and browser string",
            "salt that changes every day", "No profile is created",
        })
            Assert.Contains(text, demo);

        var own = Html.StripTags(SitePages.Privacy(Site with { Organization = new JsonObject { ["email"] = "privacy@northlight.example" } }, Options(), "/privacy"));
        Assert.Contains("emailed to Northlight Studio", own);
        Assert.Contains("privacy@northlight.example", own);
        Assert.DoesNotContain("info@loomwork.link", own);
    }
}
