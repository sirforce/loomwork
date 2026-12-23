using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Client;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Demo;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Http;

using Loomwork.Starter.Forms;

namespace Loomwork.Starter.Tests;

/// <summary>A fake Loomwork API: site settings, empty content, forms, and recorded form posts.</summary>
public sealed class StubApi : HttpMessageHandler
{
    public sealed record Call(string Method, string Path, string Body);

    public List<Call> Calls { get; } = [];
    public Dictionary<string, string> Forms { get; } = new();
    /// <summary>Response to a submission: status and JSON body.</summary>
    public Func<JsonNode, (int Status, string Body)> OnSubmit { get; set; } =
        _ => (202, """{ "data": { "received": true, "ending": { "id": "thanks", "title": "Thanks!", "message": "We'll reply within two days.", "redirect_url": null } } }""");

    /// <summary>Answers a request before the defaults when it returns a result (method, path with query, body).</summary>
    public Func<string, string, string, (int Status, string Body)?>? Handle { get; set; }
    /// <summary>Request headers of every call, in order (for checking the key and forwarded visitor headers).</summary>
    public List<System.Net.Http.Headers.HttpRequestHeaders> Headers { get; } = [];

    public IEnumerable<JsonNode> Submissions => Calls.Where(c => c.Method == "POST" && c.Path.EndsWith("/submissions/")).Select(c => JsonNode.Parse(c.Body)!);
    public IEnumerable<string> Events => Calls.Where(c => c.Path.EndsWith("/events/")).Select(c => (string)JsonNode.Parse(c.Body)!["type"]!);

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var path = request.RequestUri!.AbsolutePath;
        var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct);
        lock (Calls)
        {
            Calls.Add(new Call(request.Method.Method, path, body));
            Headers.Add(request.Headers);
        }
        (int, string) result = Handle?.Invoke(request.Method.Method, request.RequestUri.PathAndQuery, body) ?? (request.Method.Method, path) switch
        {
            ("GET", "/v2/seo/site/") => (200, """{ "data": { "name": "Northlight Studio", "base_url": "https://northlight.example", "default_locale": "en", "locales": ["en"], "organization": { "email": "hello@northlight.example" } } }"""),
            ("GET", var p) when FormKey(p) is { } key => Forms.TryGetValue(key, out var json) ? (200, json) : (404, """{ "code": "NOT_FOUND", "message": "Not found" }"""),
            ("POST", var p) when p.EndsWith("/events/") => (202, """{ "data": { "received": true } }"""),
            ("POST", var p) when p.EndsWith("/submissions/") => OnSubmit(JsonNode.Parse(body)!),
            ("GET", _) => (200, """{ "data": [], "meta": { "count": 0, "previous_page": null, "next_page": null } }"""),
            _ => (404, """{ "code": "NOT_FOUND" }"""),
        };
        return new HttpResponseMessage((HttpStatusCode)result.Item1) { Content = new StringContent(result.Item2, Encoding.UTF8, "application/json") };
    }

    private static string? FormKey(string path) => Regex.Match(path, "^/v2/forms/([a-z0-9-]+)/$") is { Success: true } m ? m.Groups[1].Value : null;

    // Shared by every client the factory builds; never disposed with one of them.
    protected override void Dispose(bool disposing) { }
}

/// <summary>The site in memory against <see cref="StubApi"/>, with the given settings.</summary>
public sealed class StubSite : IAsyncDisposable
{
    public StubApi Api { get; } = new();
    public WebApplicationFactory<Program> Factory { get; }

    public StubSite(params (string Key, string? Value)[] settings)
    {
        var options = LaunchTests.Options(settings);
        Factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b.ConfigureTestServices(s =>
        {
            s.AddSingleton(options);
            s.AddSingleton(new LoomworkOptions { BaseUrl = options.ApiUrl, Token = options.ReadToken });
            s.ConfigureAll<HttpClientFactoryOptions>(o => o.HttpMessageHandlerBuilderActions.Add(h => h.PrimaryHandler = Api));
        }));
    }

    public HttpClient Client(bool redirects = false) =>
        Factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = redirects, HandleCookies = true });

    public ValueTask DisposeAsync() => Factory.DisposeAsync();
}

/// <summary>/contact, /forms/{key}, the demo chrome, consent and CSP, end to end against a fake API.</summary>
public sealed partial class SiteFeatureTests
{
    private const string Brief = """
    { "data": { "key": "project-brief", "name": "Project brief", "started_token": "st-123",
      "settings": { "turnstile": true, "closed": false, "closed_message": null, "save_and_continue": false },
      "definition": {
        "layout": "steps",
        "fields": [
          { "key": "name", "type": "short_text", "label": "Your name", "required": true },
          { "key": "email", "type": "email", "label": "Email", "required": true },
          { "key": "budget", "type": "single_choice", "label": "Budget", "required": true,
            "options": [ { "value": "small", "label": "Under $20k" }, { "value": "large", "label": "$20k or more" } ] },
          { "key": "details", "type": "long_text", "label": "Details" },
          { "key": "utm_source", "type": "hidden", "source": "query" } ],
        "steps": [ { "id": "who", "title": "About you", "fields": ["name", "email"] }, { "id": "what", "fields": ["budget", "details"] } ],
        "endings": [ { "id": "thanks", "title": "Thanks!", "message": "We'll reply within two days." } ] } } }
    """;

    private static readonly (string, string?)[] Demo =
        [("LOOMWORK_DEMO", "true"), ("TURNSTILE_SITE_KEY", "1x00000000000000000000AA"), ("POSTHOG_KEY", "phc_abcdefgh12345"), ("LOOMWORK_SITE_ID", "agency")];

    private static Dictionary<string, string> Hidden(string html) => HiddenInput().Matches(html)
        .ToDictionary(m => m.Groups[1].Value, m => WebUtility.HtmlDecode(m.Groups[2].Value));

    private static async Task<string> Post(HttpClient client, string path, string page, params (string, string)[] fields)
    {
        var form = Hidden(page);
        foreach (var (k, v) in fields) form[k] = v;
        var res = await client.PostAsync(path, new FormUrlEncodedContent(form));
        Assert.True(res.StatusCode is HttpStatusCode.OK, $"{path}: {(int)res.StatusCode}");
        return await res.Content.ReadAsStringAsync();
    }

    [Fact]
    public async Task The_contact_page_falls_back_to_a_built_in_form_and_sends_the_plain_body()
    {
        await using var site = new StubSite(Demo);
        var client = site.Client();
        var res = await client.GetAsync("/contact");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var page = await res.Content.ReadAsStringAsync();

        Assert.Contains("<title>Contact | Northlight Studio (Loomwork demo)</title>", page);
        Assert.Contains("class=\"demo-bar\" role=\"note\"", page);
        Assert.Contains("class=\"sample-badge\"", page);
        Assert.Contains("class=\"lw-demo-panel\"", page);
        Assert.Contains("https://dj.loomwork.link", page);
        Assert.Contains("goes to the Loomwork team, not to the fictitious business", page);
        foreach (var name in new[] { "f.name", "f.email", "f.message", "website", "__state", "__RequestVerificationToken" })
            Assert.Contains($"name=\"{name}\"", page);
        Assert.Contains("class=\"cf-turnstile\" data-sitekey=\"1x00000000000000000000AA\"", page);
        Assert.Contains("challenges.cloudflare.com", res.Headers.GetValues("Content-Security-Policy").Single());
        Assert.Contains("no-store", res.Headers.CacheControl!.ToString());
        Assert.DoesNotContain("cms_read_", page);
        foreach (var link in new[] { "https://www.loomwork.link", "https://github.com/sirforce/loomwork", "https://brentferree.com/loomwork", "/contact", "/privacy" })
            Assert.Contains($"href=\"{link}\"", page);
        Assert.Empty(site.Api.Events); // no published form, so no events

        // Without the Turnstile token: asked to complete the check, nothing sent.
        var noToken = await Post(client, "/contact", page, ("f.name", "Ada"), ("f.email", "ada@example.com"), ("f.message", "Hello"), ("action", "next"));
        Assert.Contains("please complete the check below", noToken);
        Assert.Empty(site.Api.Submissions);

        var done = await Post(client, "/contact", noToken, ("f.name", "Ada"), ("f.email", "ada@example.com"), ("f.message", "Hello"),
            ("action", "next"), ("cf-turnstile-response", "tok-1"));
        var sent = Assert.Single(site.Api.Submissions);
        Assert.Equal("ada@example.com", (string?)sent["email"]);
        Assert.Equal("Hello", (string?)sent["message"]);
        Assert.Equal("Ada", (string?)sent["name"]);
        Assert.Equal("tok-1", (string?)sent["turnstile_token"]);
        Assert.Equal("", (string?)sent["website"]);
        Assert.Equal("https://northlight.example/contact", (string?)sent["page_url"]);
        Assert.Null(sent["answers"]);
        Assert.Contains("data-track=\"form_submit\"", done);
        Assert.Contains("Thanks!", done);
    }

    [Fact]
    public async Task A_step_form_validates_each_step_goes_back_and_submits_answers_hidden_values_and_tokens()
    {
        await using var site = new StubSite(Demo);
        site.Api.Forms["project-brief"] = Brief;
        var client = site.Client();
        var page = await client.GetStringAsync("/forms/project-brief?utm_source=ads");
        Assert.Contains("Step 1 of 2", page);
        Assert.Contains("About you", page);
        Assert.Contains("data-track=\"form_view\"", page);
        Assert.DoesNotContain("cf-turnstile", page);
        Assert.Equal(["view"], site.Api.Events);

        var invalid = await Post(client, "/forms/project-brief", page, ("f.name", "Ada"), ("f.email", "nope"), ("action", "next"));
        Assert.Contains("<a href=\"#f-email\">Email: Please enter a valid email address</a>", invalid);
        Assert.Contains("aria-describedby=\"f-email-error\" aria-invalid=\"true\"", invalid);
        Assert.Contains("value=\"nope\"", invalid);

        var step2 = await Post(client, "/forms/project-brief", invalid, ("f.name", "Ada"), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains("Step 2 of 2", step2);
        Assert.Contains("name=\"f.budget\"", step2);
        Assert.Contains("value=\"back\"", step2);
        Assert.Contains("cf-turnstile", step2);
        Assert.Equal(["view", "start"], site.Api.Events);

        var back = await Post(client, "/forms/project-brief", step2, ("f.budget", "large"), ("action", "back"));
        Assert.Contains("value=\"ada@example.com\"", back);
        step2 = await Post(client, "/forms/project-brief", back, ("f.name", "Ada"), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains("id=\"f-budget-1\" name=\"f.budget\" type=\"radio\" value=\"large\" checked", step2);

        var done = await Post(client, "/forms/project-brief", step2, ("f.budget", "large"), ("f.details", "A new site"), ("action", "next"),
            ("cf-turnstile-response", "tok-2"));
        var sent = Assert.Single(site.Api.Submissions);
        Assert.Equal("""{"name":"Ada","email":"ada@example.com","budget":"large","details":"A new site","utm_source":"ads"}""", sent["answers"]!.ToJsonString());
        Assert.Equal("ads", (string?)sent["hidden"]!["utm_source"]);
        Assert.Equal("st-123", (string?)sent["started_token"]);
        Assert.Equal("tok-2", (string?)sent["turnstile_token"]);
        Assert.Contains("We&#39;ll reply within two days.", done);
        Assert.Equal(["view", "start"], site.Api.Events);
    }

    [Fact]
    public async Task Field_errors_from_the_api_take_the_visitor_back_to_the_step()
    {
        await using var site = new StubSite(Demo);
        site.Api.Forms["project-brief"] = Brief;
        site.Api.OnSubmit = _ => (422, """{ "code": "VALIDATION_ERROR", "message": "Invalid", "details": { "errors": { "email": ["Use a work email address"] } } }""");
        var client = site.Client();
        var page = await client.GetStringAsync("/forms/project-brief");
        page = await Post(client, "/forms/project-brief", page, ("f.name", "Ada"), ("f.email", "ada@example.com"), ("action", "next"));
        var res = await Post(client, "/forms/project-brief", page, ("f.budget", "small"), ("action", "next"), ("cf-turnstile-response", "t"));
        Assert.Contains("Step 1 of", res);
        Assert.Contains("<a href=\"#f-email\">Email: Use a work email address</a>", res);
        Assert.Contains("Please check the highlighted answers.", res);
    }

    private static string Application(bool required) => $$"""
    { "data": { "key": "apply", "name": "Apply", "started_token": "st-1",
      "settings": { "turnstile": false, "closed": false, "closed_message": null, "save_and_continue": false },
      "definition": { "layout": "single", "fields": [
          { "key": "email", "type": "email", "label": "Email", "required": true },
          { "key": "resume", "type": "file", "label": "Resume", "required": {{(required ? "true" : "false")}} },
          { "key": "ref", "type": "hidden", "source": "query" } ] } } }
    """;

    [Fact]
    public async Task A_required_file_field_stops_the_form_with_a_message_and_nothing_is_sent()
    {
        await using var site = new StubSite(Demo);
        site.Api.Forms["apply"] = Application(required: true);
        var client = site.Client();
        var page = await client.GetStringAsync("/forms/apply");
        Assert.Contains("Resume <span class=\"lw-form__req\" aria-hidden=\"true\">*</span>", page);
        Assert.Contains(FormRenderer.FileBlocked, page);

        var res = await Post(client, "/forms/apply", page, ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains($"<a href=\"#f-resume\">Resume: {FormRenderer.FileBlocked}</a>", res);
        Assert.Contains("id=\"f-resume-error\"", res);
        Assert.Contains("value=\"ada@example.com\"", res);
        Assert.DoesNotContain("Please check the highlighted answers.", res);
        Assert.Empty(site.Api.Submissions);
    }

    [Fact]
    public async Task An_optional_file_field_never_blocks()
    {
        await using var site = new StubSite(Demo);
        site.Api.Forms["apply"] = Application(required: false);
        var client = site.Client();
        var page = await client.GetStringAsync("/forms/apply");
        Assert.Contains("File uploads aren't available on this site", page);
        var done = await Post(client, "/forms/apply", page, ("f.email", "ada@example.com"), ("action", "next"));
        var sent = Assert.Single(site.Api.Submissions);
        Assert.Equal("""{"email":"ada@example.com"}""", sent["answers"]!.ToJsonString());
        Assert.Contains("Thanks!", done);
    }

    [Fact]
    public async Task Api_errors_for_fields_without_a_control_are_always_shown()
    {
        await using var site = new StubSite(Demo);
        site.Api.Forms["apply"] = Application(required: false);
        site.Api.OnSubmit = _ => (422, """{ "code": "VALIDATION_ERROR", "message": "Invalid", "details": { "errors": { "resume": ["This field is required"], "ref": ["Too long"] } } }""");
        var client = site.Client();
        var page = await client.GetStringAsync("/forms/apply");
        var res = await Post(client, "/forms/apply", page, ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains("There are 2 problems", res);
        Assert.Contains($"<a href=\"#f-resume\">Resume: {FormRenderer.FileBlocked}</a>", res);
        Assert.Contains("<li>Ref: Too long</li>", res);
        Assert.DoesNotContain("Please check the highlighted answers.", res);
    }

    private static readonly (string, string?)[] DemoFiles = [.. Demo, ("LOOMWORK_DEMO_FILES", "true")];

    [Fact]
    public async Task Demonstration_files_show_a_picker_and_an_optional_file_field_sends_nothing_for_it()
    {
        Assert.False(LaunchTests.Options(("LOOMWORK_DEMO", "true")).DemoFiles);
        await using var site = new StubSite(DemoFiles);
        site.Api.Forms["apply"] = Application(required: false);
        var client = site.Client();
        var page = await client.GetStringAsync("/forms/apply");
        Assert.Contains("<input id=\"f-resume\" type=\"file\" aria-describedby=\"f-resume-note\">", page);
        Assert.Contains(FormRenderer.FileDemoNote, page);
        Assert.DoesNotContain("enctype", page);

        // a hand-made post that names the field: not read, not passed on
        var done = await Post(client, "/forms/apply", page, ("f.email", "ada@example.com"), ("f.resume", "cv.pdf"), ("action", "next"));
        var sent = Assert.Single(site.Api.Submissions);
        Assert.Equal("""{"email":"ada@example.com"}""", sent["answers"]!.ToJsonString());
        Assert.DoesNotContain("cv.pdf", sent.ToJsonString());
        Assert.Contains("Thanks!", done);
    }

    [Fact]
    public async Task Demonstration_files_a_required_file_field_still_stops_the_form()
    {
        await using var site = new StubSite(DemoFiles);
        site.Api.Forms["apply"] = Application(required: true);
        var client = site.Client();
        var page = await client.GetStringAsync("/forms/apply");
        var res = await Post(client, "/forms/apply", page, ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains($"<a href=\"#f-resume\">Resume: {FormRenderer.FileDemoBlocked}</a>", res);
        Assert.Empty(site.Api.Submissions);
    }

    [Theory]
    [InlineData(403, "TURNSTILE_FAILED", "We couldn&#39;t confirm that you&#39;re not a robot")]
    [InlineData(429, "RATE_LIMITED", "Too many messages have been sent from your connection")]
    [InlineData(409, "FORM_CLOSED", "This form is closed")]
    [InlineData(500, "INTERNAL", "couldn&#39;t be sent just now")]
    public async Task Api_refusals_become_friendly_messages(int status, string code, string expected)
    {
        await using var site = new StubSite(Demo);
        site.Api.OnSubmit = _ => (status, $$"""{ "code": "{{code}}", "message": "x" }""");
        var client = site.Client();
        var page = await client.GetStringAsync("/contact");
        var res = await Post(client, "/contact", page, ("f.email", "ada@example.com"), ("f.message", "Hi"), ("action", "next"), ("cf-turnstile-response", "t"));
        Assert.Contains(expected, res);
        if (status == 403) Assert.Contains("cf-turnstile", res);
    }

    [Fact]
    public async Task Unknown_forms_are_404_and_tampered_state_starts_again()
    {
        await using var site = new StubSite(Demo);
        var client = site.Client();
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/forms/nope")).StatusCode);
        var page = await client.GetStringAsync("/contact");
        var res = await Post(client, "/contact", page, ("__state", "forged"), ("f.email", "a@b.co"), ("action", "next"));
        Assert.Contains("started again", res);
        Assert.Empty(site.Api.Submissions);
    }

    [Fact]
    public async Task Posts_without_an_antiforgery_token_are_refused()
    {
        await using var site = new StubSite(Demo);
        var client = site.Client();
        var page = await client.GetStringAsync("/contact");
        var form = Hidden(page);
        form.Remove("__RequestVerificationToken");
        form["f.email"] = "a@b.co";
        var res = await client.PostAsync("/contact", new FormUrlEncodedContent(form));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Demo_and_privacy_pages_render()
    {
        await using var site = new StubSite(Demo);
        var client = site.Client();
        var privacy = await client.GetStringAsync("/privacy");
        Assert.Contains("<title>Privacy | Northlight Studio (Loomwork demo)</title>", privacy);
        Assert.Contains("id=\"analytics-posthog\"", privacy);
        Assert.DoesNotContain("Google Analytics", privacy);
        Assert.Contains("info@loomwork.link", privacy);
        Assert.Contains("id=\"loomwork-analytics\"", privacy);
        Assert.Contains("/js/analytics.js", privacy);
        Assert.DoesNotContain("consent-banner", privacy);
        var demo = await client.GetStringAsync("/demo");
        Assert.Contains("isn&#39;t a real business", demo);

        await using var plain = new StubSite();
        var res = await plain.Client().GetAsync("/demo");
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        var html = await plain.Client().GetStringAsync("/privacy");
        Assert.DoesNotContain("demo-bar", html);
        Assert.DoesNotContain("(Loomwork demo)", html);
        Assert.DoesNotContain("loomwork-analytics", html);
        Assert.Contains("hello@northlight.example", html);
        Assert.Contains("Built with Loomwork", html);
        Assert.StartsWith("default-src 'self'; script-src 'self'; ", res.Headers.GetValues("Content-Security-Policy").Single());
    }

    [Fact]
    public async Task Demo_pages_end_with_the_Loomwork_panel_after_the_footer_and_the_policy_is_unchanged()
    {
        await using var site = new StubSite(Demo);
        var res = await site.Client().GetAsync("/privacy");
        var html = await res.Content.ReadAsStringAsync();
        var start = html.IndexOf("<section class=\"lw-demo-panel\"", StringComparison.Ordinal);
        Assert.True(start > html.IndexOf("</footer>", StringComparison.Ordinal), "the panel comes after the site's footer");
        Assert.True(html.IndexOf("class=\"sample-badge\"", StringComparison.Ordinal) > start);
        var panel = html[start..(html.IndexOf("</section>", start, StringComparison.Ordinal) + 10)];
        Assert.Contains("aria-labelledby=\"lw-demo-panel-title\"", panel);
        Assert.Contains("id=\"lw-demo-panel-title\">This is a Loomwork demo</h2>", panel);
        Assert.Contains("is fictitious. Every page is managed in Loomwork, an open-source headless CMS.", panel);
        Assert.Contains("<a class=\"lw-demo-panel__cta\" href=\"https://www.loomwork.link\">Explore Loomwork", panel);
        Assert.Equal(6, Regex.Matches(panel, "class=\"lw-demo-panel__card\"").Count);
        Assert.DoesNotContain("agency.loomwork.link", panel);
        Assert.Contains("<span class=\"lw-demo-panel__name\">Harbor Table</span><span class=\"lw-demo-panel__desc\">Restaurant · Nuxt</span>", panel);
        Assert.Contains(">More demos</h3>", panel);
        foreach (var href in new[] { DemoNotices.DemosUrl, DemoNotices.RepoUrl, DemoNotices.AuthorUrl }) Assert.Contains($"href=\"{href}\"", panel);
        Assert.DoesNotContain("style=", panel);
        // the site's footer keeps its own links; Loomwork's are in the panel
        var footer = html[html.IndexOf("<footer", StringComparison.Ordinal)..html.IndexOf("</footer>", StringComparison.Ordinal)];
        Assert.Contains("href=\"/privacy\"", footer);
        Assert.DoesNotContain("Source code (AGPL-3.0)", footer);
        Assert.StartsWith("default-src 'self'; script-src 'self'", res.Headers.GetValues("Content-Security-Policy").Single());

        await using var plain = new StubSite();
        var plainRes = await plain.Client().GetAsync("/privacy");
        var real = await plainRes.Content.ReadAsStringAsync();
        Assert.Equal(LightboxTests.StrictPolicy, plainRes.Headers.GetValues("Content-Security-Policy").Single());
        Assert.DoesNotContain("lw-demo-panel", real);
        Assert.Contains("Source code (AGPL-3.0)", real);
    }

    [Fact]
    public void The_panel_describes_showcase_demos_and_escapes_everything_else()
    {
        Assert.Equal(DemoNotices.ShowcaseDemos.Select(d => new Uri(d.Url).Host.Split('.')[0]), DemoNotices.ShowcaseDemoDetails.Select(d => d.Id));
        Assert.Equal("Volta One", DemoNotices.DemoInfo("Volta", "http://localhost:4507")?.Name);
        Assert.Null(DemoNotices.DemoInfo("Elsewhere", "https://shop.example.com"));
        var html = DemoNotices.Panel("<b>A & B</b>", [("\"><script>", "https://x.example/?a=\"b\"")]);
        Assert.Contains("&lt;b&gt;A &amp; B&lt;/b&gt; is fictitious.", html);
        Assert.DoesNotContain("<script>", html);
        Assert.DoesNotContain("<svg", html);
        Assert.DoesNotContain("More demos", DemoNotices.Panel("A", []));
    }

    [Fact]
    public async Task Google_analytics_waits_for_consent()
    {
        await using var site = new StubSite(("GA4_MEASUREMENT_ID", "G-ABC1234"), ("GTM_CONTAINER_ID", "GTM-WXYZ12"));
        var client = site.Client();
        var res = await client.GetAsync("/privacy");
        var before = await res.Content.ReadAsStringAsync();
        Assert.Contains("id=\"consent-banner\"", before);
        Assert.DoesNotContain("data-consent-banner hidden", before);
        Assert.Contains("data-cookie-settings", before);
        Assert.DoesNotContain("<script src=\"https://www.googletagmanager.com", before);
        Assert.DoesNotContain("ns.html", before);
        Assert.Contains("\"consentRequired\":true", before);
        Assert.Contains("https://www.googletagmanager.com", res.Headers.GetValues("Content-Security-Policy").Single());

        var cross = new HttpRequestMessage(HttpMethod.Post, "/consent") { Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["choice"] = "accept" }) };
        cross.Headers.Add("Sec-Fetch-Site", "cross-site");
        Assert.Equal(HttpStatusCode.Forbidden, (await client.SendAsync(cross)).StatusCode);

        var accept = await client.PostAsync("/consent", new FormUrlEncodedContent(new Dictionary<string, string> { ["choice"] = "accept", ["return"] = "/privacy" }));
        Assert.Equal(HttpStatusCode.Redirect, accept.StatusCode);
        Assert.Equal("/privacy", accept.Headers.Location!.ToString());
        Assert.Contains(accept.Headers.GetValues("Set-Cookie"), c => c.StartsWith("loomwork_consent=accepted"));

        var after = await client.GetStringAsync("/privacy");
        Assert.Contains("data-consent-banner hidden", after);
        Assert.Contains("https://www.googletagmanager.com/ns.html?id=GTM-WXYZ12", after);

        var reject = await client.PostAsync("/consent", new FormUrlEncodedContent(new Dictionary<string, string> { ["choice"] = "reject", ["return"] = "https://evil.example" }));
        Assert.Equal("/", reject.Headers.Location!.ToString());
        Assert.DoesNotContain("ns.html", await client.GetStringAsync("/privacy"));
    }

    [Fact]
    public async Task Consent_endpoint_is_off_without_cookie_setting_providers()
    {
        await using var site = new StubSite(("POSTHOG_KEY", "phc_abcdefgh12345"));
        var res = await site.Client().PostAsync("/consent", new FormUrlEncodedContent(new Dictionary<string, string> { ["choice"] = "accept" }));
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
    }

    [GeneratedRegex("<input type=\"hidden\" name=\"([^\"]+)\" value=\"([^\"]*)\">")] private static partial Regex HiddenInput();
}
