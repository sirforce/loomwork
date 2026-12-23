using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Demo;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Tests;

/// <summary>
/// What a visitor reads when a page is rendered from its schema: years, money, units, choices and links as a person
/// would write them, anchors that exist, and, on demos, no links to made-up hosts.
/// </summary>
public sealed partial class PolishTests
{
    private static string Facts(string fieldsJson, string defsJson, RenderContext? ctx = null)
    {
        var defs = JsonNode.Parse(defsJson)!.AsArray().Select(n => FieldDef.Parse(n!)).ToList();
        var sb = new StringBuilder();
        FieldRenderer.Fields(sb, JsonNode.Parse(fieldsJson)!.AsObject(), defs, ctx ?? new RenderContext());
        return sb.ToString();
    }

    private static string Text(string html) => Regex.Replace(WebUtility.HtmlDecode(Regex.Replace(html, "<[^>]+>", " ")), @"\s+", " ").Trim();

    [Theory]
    [InlineData("year", 2025, "2025")]
    [InlineData("joined_year", 2015, "2015")]
    [InlineData("since_year", 2018, "2018")]
    [InlineData("founded", 1998, "1998")]
    [InlineData("year_opened", 2016, "2016")]
    [InlineData("seat_limit", 2025, "2,025")]
    [InlineData("year", 12500, "12,500")]
    [InlineData("visitors", 118000, "118,000")]
    public void Years_are_not_grouped_and_other_numbers_are(string key, int value, string expected)
    {
        Assert.Equal(expected, FieldRenderer.Number(JsonNode.Parse(value.ToString()), new RenderContext(), key));
    }

    [Fact]
    public void Labels_lose_editor_hints_in_brackets()
    {
        Assert.Equal("Joined", Html.Label("Joined (year)"));
        Assert.Equal("Starting price", Html.Label("Starting price (USD)"));
        Assert.Equal("Rating", Html.Label("Rating (1-5)"));
        Assert.Equal("Client", Html.Label("Client"));
        Assert.Equal("(untitled)", Html.Label("(untitled)"));
        var html = Facts("""{ "joined_year": 2019 }""", """[{ "key": "joined_year", "name": "Joined (year)", "type": "number" }]""");
        Assert.Contains("<dt>Joined</dt><dd>2019</dd>", html);
    }

    [Fact]
    public void A_number_with_a_unit_in_its_key_reads_with_the_unit()
    {
        var html = Facts("""{ "duration_weeks": 14, "prep_minutes": 1 }""",
            """[{ "key": "duration_weeks", "name": "Duration (weeks)", "type": "number" }, { "key": "prep_minutes", "name": "Prep minutes", "type": "number" }]""");
        Assert.Contains("<dt>Duration</dt><dd>14 weeks</dd>", html);
        Assert.Contains("<dt>Prep</dt><dd>1 minute</dd>", html);
        var noted = Facts("""{ "water_temp_c": 94, "weight_grams": 1000, "rating": 5, "images": ["https://m.test/a.png", "https://m.test/b.png"], "image_alt": "Two prints" }""",
            """
            [{ "key": "water_temp_c", "name": "Water temperature (°C)", "type": "number" }, { "key": "weight_grams", "name": "Weight (g)", "type": "number" },
             { "key": "rating", "name": "Rating (1-5)", "type": "number" }, { "key": "images", "name": "Images", "type": "media", "multiple": true },
             { "key": "image_alt", "name": "Image alt text", "type": "short_text" }]
            """);
        Assert.Contains("<dt>Water temperature</dt><dd>94 °C</dd>", noted);
        Assert.Contains("<dt>Weight</dt><dd>1,000 g</dd>", noted);
        Assert.Contains("<dt>Rating</dt><dd>5</dd>", noted);
        Assert.DoesNotContain("Image alt text", noted);
    }

    [Fact]
    public void Prices_are_money_in_the_currency_the_label_or_a_sibling_names()
    {
        var html = Facts("""{ "starting_price": 18000 }""", """[{ "key": "starting_price", "name": "Starting price (USD)", "type": "number" }]""");
        Assert.Contains("<dt>Starting price</dt><dd>$18,000</dd>", html);
        var eur = Facts("""{ "price": 12.5, "currency": "EUR" }""",
            """[{ "key": "price", "name": "Price", "type": "number" }, { "key": "currency", "name": "Currency", "type": "short_text" }]""");
        Assert.Contains("<dd>€12.50</dd>", eur);
        Assert.DoesNotContain("Currency", eur);
        // The catalog's prices ("format": "money") are in minor units
        var minor = Facts("""{ "price": 4000, "currency": "USD" }""",
            """[{ "key": "price", "name": "Price", "type": "number", "format": "money" }, { "key": "currency", "name": "Currency", "type": "short_text" }]""");
        Assert.Contains("<dd>$40.00</dd>", minor);
    }

    [Fact]
    public void A_minimum_and_a_maximum_read_as_one_range()
    {
        const string defs = """
        [{ "key": "employment_type", "name": "Employment type", "type": "dropdown" },
         { "key": "salary_min", "name": "Salary minimum", "type": "number" }, { "key": "salary_max", "name": "Salary maximum", "type": "number" },
         { "key": "salary_unit", "name": "Salary unit", "type": "dropdown" }, { "key": "currency", "name": "Currency", "type": "short_text" }]
        """;
        var html = Facts("""{ "employment_type": "FULL_TIME", "salary_min": 118000, "salary_max": 138000, "salary_unit": "YEAR", "currency": "USD" }""", defs);
        var text = Text(html);
        Assert.Contains("Employment type Full time", text);
        Assert.Contains("Salary $118,000 to $138,000 a year", text);
        Assert.DoesNotContain("YEAR", text);
        Assert.DoesNotContain("Currency", text);
        Assert.DoesNotContain("minimum", text);

        var hourly = Text(Facts("""{ "salary_min": 55, "salary_max": 55, "salary_unit": "HOUR", "currency": "USD" }""", defs));
        Assert.Contains("Salary $55 an hour", hourly);
        // One end alone is an ordinary fact
        Assert.Contains("Salary minimum $40,000", Text(Facts("""{ "salary_min": 40000 }""", defs)));
    }

    [Fact]
    public void Choices_stored_as_constants_read_as_words()
    {
        Assert.Equal("Full time", Html.Choice("FULL_TIME"));
        Assert.Equal("Leadership", Html.Choice("leadership"));
        Assert.Equal("Working together", Html.Choice("working-together"));
        Assert.Equal("On-site", Html.Choice("On-site"));
        Assert.Equal("B2B technology", Html.Choice("B2B technology"));
        Assert.Equal("USD", Html.Choice("USD"));
    }

    [Fact]
    public void A_written_label_replaces_the_number_it_describes()
    {
        var html = Facts("""{ "typical_duration_weeks": 6, "duration_label": "5 to 7 weeks" }""",
            """[{ "key": "typical_duration_weeks", "name": "Typical duration (weeks)", "type": "number" }, { "key": "duration_label", "name": "Duration label", "type": "short_text" }]""");
        Assert.Equal("Typical duration 5 to 7 weeks", Text(html));
        // Without the written label the number shows, with its unit
        var alone = Facts("""{ "typical_duration_weeks": 6 }""", """[{ "key": "typical_duration_weeks", "name": "Typical duration (weeks)", "type": "number" }]""");
        Assert.Equal("Typical duration 6 weeks", Text(alone));
    }

    [Fact]
    public void Links_show_the_address_without_the_scheme_and_a_URL_label_loses_URL()
    {
        var html = Facts("""{ "project_url": "https://fenwick.test/app/", "links": ["https://social.test/@ada", "https://network.test/in/ada"] }""",
            """[{ "key": "project_url", "name": "Project URL", "type": "short_text" }, { "key": "links", "name": "Links", "type": "short_text", "multiple": true }]""");
        Assert.Contains("<dt>Project</dt><dd><a href=\"https://fenwick.test/app/\">fenwick.test/app</a></dd>", html);
        Assert.Contains("<a href=\"https://social.test/@ada\">social.test/@ada</a>", html);
    }

    [Fact]
    public void On_a_demo_links_to_made_up_hosts_lead_to_the_demo_notice()
    {
        Assert.True(DemoNotices.IsFictitiousUrl("https://network.example/in/adarennick"));
        Assert.True(DemoNotices.IsFictitiousUrl("https://shop.test"));
        Assert.True(DemoNotices.IsFictitiousUrl("http://kestrel.example:8080/app"));
        Assert.False(DemoNotices.IsFictitiousUrl("https://www.loomwork.link/example"));
        Assert.False(DemoNotices.IsFictitiousUrl("mailto:hello@northlight.example"));
        Assert.False(DemoNotices.IsFictitiousUrl("/work"));

        const string fields = """{ "project_url": "https://fenwickmutual.example", "links": ["https://social.example/@ada"], "site_label": "Visit the shop", "site_url": "https://ostra.example" }""";
        const string defs = """
        [{ "key": "project_url", "name": "Project URL", "type": "short_text" }, { "key": "links", "name": "Links", "type": "short_text", "multiple": true },
         { "key": "site_label", "name": "Label", "type": "short_text" }, { "key": "site_url", "name": "URL", "type": "short_text" }]
        """;
        var demo = Facts(fields, defs, new RenderContext { Demo = true });
        Assert.DoesNotContain(".example\"", demo);
        Assert.Contains("<a href=\"/demo\">fenwickmutual.example</a>", demo);
        Assert.Contains("<a href=\"/demo\">social.example/@ada</a>", demo);
        Assert.Contains("href=\"/demo\">Visit the shop</a>", demo);
        var real = Facts(fields, defs);
        Assert.Contains("href=\"https://fenwickmutual.example\"", real);

        var social = new List<SocialLink> { new("linkedin", "https://linkedin.example/northlight", "LinkedIn", null), new("github", "https://github.com/sirforce/loomwork", "GitHub", null) };
        var links = DemoNotices.SocialLinks(social, new RenderContext { Demo = true });
        Assert.Equal("/demo", links[0].Url);
        Assert.Equal("https://github.com/sirforce/loomwork", links[1].Url);
        Assert.Same(social, DemoNotices.SocialLinks(social, new RenderContext()));
    }

    [Fact]
    public void A_single_image_or_file_has_no_heading_and_form_settings_are_not_facts()
    {
        var html = Facts("""{ "swatch_image": "https://m.test/a.png", "placeholder": "you@example.com", "button_label": "Subscribe", "email_placeholder": "Email", "note": "Monthly." }""",
            """
            [{ "key": "swatch_image", "name": "Hero image", "type": "media" }, { "key": "placeholder", "name": "Placeholder", "type": "short_text" },
             { "key": "button_label", "name": "Button label", "type": "short_text" }, { "key": "email_placeholder", "name": "Email placeholder", "type": "short_text" },
             { "key": "note", "name": "Note", "type": "short_text" }]
            """);
        Assert.DoesNotContain("Hero image</h", html);
        Assert.Contains("<img", html);
        Assert.DoesNotContain("you@example.com", html);
        Assert.DoesNotContain("Subscribe", html);
        Assert.DoesNotContain("placeholder", html, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("Monthly.", html);
    }

    [Fact]
    public void Sections_can_be_linked_to_by_their_anchor_or_heading_once_per_page()
    {
        var ctx = new RenderContext();
        string Section(string json) => SectionRenderer.Render(JsonNode.Parse(json)!.AsObject(), null, ctx);
        Assert.Contains("<section class=\"section section--job_list\" data-section=\"job_list\" id=\"open-roles\"", Section("""{ "type": "job_list", "fields": { "heading": "Open roles" } }"""));
        Assert.Contains(" id=\"jobs\"", Section("""{ "type": "rich_text", "fields": { "heading": "Something else", "anchor": "#Jobs", "body": "<p>x</p>" } }"""));
        // The same heading again, or a name the layout uses, gets no second id
        Assert.DoesNotContain(" id=", Section("""{ "type": "job_list", "fields": { "heading": "Open roles" } }"""));
        Assert.DoesNotContain(" id=", Section("""{ "type": "rich_text", "fields": { "heading": "Main", "body": "<p>x</p>" } }"""));
        Assert.DoesNotContain(" id=", Section("""{ "type": "rich_text", "fields": { "body": "<p>x</p>" } }"""));
    }

    [Fact]
    public void A_card_whose_address_is_an_anchor_is_the_anchor_not_a_link_to_it()
    {
        var ctx = new RenderContext();
        var card = JsonNode.Parse("""{ "_ref": true, "href": "/work#bea-lindahl", "title": "Bea Lindahl", "summary": "They listened." }""")!.AsObject();
        var html = FieldRenderer.Card(card, ctx);
        Assert.Contains("<article class=\"card\" id=\"bea-lindahl\">", html);
        Assert.DoesNotContain("<a ", html);
        Assert.Contains("Bea Lindahl", html);
        Assert.DoesNotContain(" id=", FieldRenderer.Card(card, ctx));
        var page = JsonNode.Parse("""{ "_ref": true, "href": "/work/fenwick", "title": "Fenwick" }""")!.AsObject();
        Assert.Contains("<a href=\"/work/fenwick\">Fenwick</a>", FieldRenderer.Card(page, ctx));
    }

    [Fact]
    public async Task Every_in_page_link_of_the_agency_sample_has_a_target()
    {
        var set = SampleSet.Load("northlight-studio");
        var pages = new Dictionary<string, string>();
        foreach (var page in set.Pages)
        {
            var def = set.Schema.PageType(page.PageType)!;
            var path = UrlPatterns.Build(def.UrlPattern ?? "/{slug}", page.Slug, page.Fields) ?? "/" + page.Slug;
            pages[path] = PageRenderer.Render(await set.ExpandedFields(page), def, page.Title, set.Context());
        }
        foreach (var (path, html) in pages)
            foreach (Match m in AnchorHref().Matches(html))
            {
                var target = m.Groups[1].Value.Length == 0 ? path : m.Groups[1].Value;
                if (!pages.TryGetValue(target, out var there) || target == "/faq") continue;
                Assert.True(there.Contains($" id=\"{m.Groups[2].Value}\"", StringComparison.Ordinal), $"{path} links to {m.Groups[1].Value}#{m.Groups[2].Value}, which has no target");
            }
    }

    [Fact]
    public async Task The_project_brief_form_is_linked_from_where_a_visitor_looks_for_it()
    {
        var set = SampleSet.Load("northlight-studio");
        foreach (var slug in new[] { "home", "services", "contact" })
        {
            var page = set.Pages.Single(p => p.Slug == slug);
            var html = PageRenderer.Render(await set.ExpandedFields(page), set.Schema.PageType(page.PageType), page.Title, new RenderContext { Schema = set.Schema, Demo = true });
            Assert.True(html.Contains("href=\"/forms/project-brief\"", StringComparison.Ordinal), $"{slug} doesn't link to the project brief");
        }
    }

    [Fact]
    public void Site_links_to_pages_that_have_no_translation_keep_their_own_address()
    {
        var fr = new RenderContext { Locale = "fr", LocalePrefix = "/fr", Commerce = true };
        Assert.Equal("/fr/about", fr.Href("/about"));
        Assert.Equal("/forms/project-brief", fr.Href("/forms/project-brief"));
        Assert.Equal("/contact", fr.Href("/contact"));
        Assert.Equal("/shop/cart", fr.Href("/shop/cart"));
        Assert.Equal("/shop", fr.Href("/shop"));
        Assert.Equal("/fr/shopping-guide", fr.Href("/shopping-guide"));
        Assert.Equal("/fr/shop", new RenderContext { Locale = "fr", LocalePrefix = "/fr" }.Href("/shop"));
    }

    [Fact]
    public void The_shop_and_form_pages_offer_no_language_they_are_not_served_in()
    {
        var site = SiteInfo.Parse(JsonNode.Parse("""{ "name": "X", "base_url": "https://x.example", "default_locale": "en", "locales": ["en", "fr"] }"""));
        Assert.Equal(2, PageShell.BuildLanguages(site, "https://x.example", null, "/about", "en").Count);
        Assert.Empty(PageShell.BuildLanguages(site, "https://x.example", null, "/shop/mug", "en", localized: false));
    }

    [Fact]
    public async Task Security_headers_and_the_favicon()
    {
        await using var site = new StubSite();
        var client = site.Factory.WithWebHostBuilder(b => b.UseSetting("environment", "Production"))
            .CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions { AllowAutoRedirect = false, BaseAddress = new Uri("https://site.test") });
        var res = await client.GetAsync("/healthz");
        Assert.Equal("max-age=31536000; includeSubDomains", res.Headers.GetValues("Strict-Transport-Security").Single());

        var icon = await client.GetAsync("/favicon.ico");
        Assert.Equal(HttpStatusCode.NoContent, icon.StatusCode);

        await using var withLogo = new StubSite();
        withLogo.Api.Handle = (method, path, _) => method == "GET" && path.StartsWith("/v2/seo/site/")
            ? (200, """{ "data": { "name": "N", "base_url": "https://n.example", "default_locale": "en", "locales": ["en"], "organization": { "logo": "https://media.test/logo.png" } } }""")
            : null;
        var redirect = await withLogo.Client().GetAsync("/favicon.ico");
        Assert.Equal(HttpStatusCode.Redirect, redirect.StatusCode);
        Assert.Equal("https://media.test/logo.png", redirect.Headers.Location!.ToString());
    }

    [Fact]
    public async Task A_missing_page_is_remembered_for_a_short_while()
    {
        await using var site = new StubSite();
        var client = site.Client();
        var first = await client.GetAsync("/zz-not-here");
        Assert.Equal(HttpStatusCode.NotFound, first.StatusCode);
        Assert.Contains("<title>Page not found | Northlight Studio</title>", await first.Content.ReadAsStringAsync());
        var calls = site.Api.Calls.Count;
        var again = await client.GetAsync("/zz-not-here");
        Assert.Equal(HttpStatusCode.NotFound, again.StatusCode);
        Assert.Equal(calls, site.Api.Calls.Count);
        Assert.True(again.Headers.Age is not null, "the second answer comes from the output cache");
    }

    [GeneratedRegex("""<a\b[^>]*\bhref="(/[^"#?]*)?#([^"]+)"[^>]*>""")] private static partial Regex AnchorHref();
}
