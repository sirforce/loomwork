using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Tests;

/// <summary>The schema-driven renderers against every page and collection item of all five sample sets.</summary>
public sealed partial class RendererTests
{
    public static TheoryData<string, string> AllPages()
    {
        var data = new TheoryData<string, string>();
        foreach (var set in SampleSet.Names)
            foreach (var p in SampleSet.Load(set).Pages) data.Add(set, p.Slug);
        return data;
    }

    public static TheoryData<string> Sets() => new(SampleSet.Names);

    [Theory]
    [MemberData(nameof(AllPages))]
    public async Task Renders_every_page_of_every_set(string setName, string slug)
    {
        var set = SampleSet.Load(setName);
        var page = set.Pages.Single(p => p.Slug == slug);
        var fields = await set.ExpandedFields(page);
        var def = set.Schema.PageType(page.PageType);
        Assert.NotNull(def);

        var html = PageRenderer.Render(fields, def, page.Title, set.Context());

        Assert.Single(H1().Matches(html));
        var sections = (page.Fields["sections"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        var rendered = sections.Where(s =>
        {
            var type = Html.Str(s, "type") ?? "";
            var f = s["fields"] as JsonObject ?? new JsonObject();
            return !SectionRenderer.IsEmptyListSection(type, f);
        }).ToList();
        Assert.Equal(rendered.Count, SectionAttr().Matches(html).Count);
        foreach (var s in rendered)
        {
            Assert.Contains($"data-section=\"{Html.Str(s, "type")}\"", html);
            if (Html.Str(s["fields"] as JsonObject, "heading") is { } heading) Assert.Contains(Html.E(heading), html);
        }
        foreach (var s in sections.Except(rendered))
            Assert.DoesNotContain($"data-section=\"{Html.Str(s, "type")}\"", html);
        AssertCleanHtml(html);
    }

    [Theory]
    [MemberData(nameof(Sets))]
    public void Renders_every_collection_item(string setName)
    {
        var set = SampleSet.Load(setName);
        Assert.NotEmpty(set.Items);
        foreach (var item in set.Items)
        {
            var col = set.Schema.Collection(item.Collection);
            Assert.NotNull(col);
            var summary = ItemSummary.From(item.Fields, col);
            Assert.False(string.IsNullOrWhiteSpace(summary.Title), $"{item.Collection}/{item.Id} has no title");
            var html = PageRenderer.Render((JsonObject)item.Fields.DeepClone(), col, summary.Title, set.Context(), "item");
            Assert.Contains($"<h1>{Html.E(summary.Title)}</h1>", html);
            AssertCleanHtml(html);
        }
    }

    [Theory]
    [MemberData(nameof(Sets))]
    public void Every_set_has_the_core_page_types_and_components(string setName)
    {
        var set = SampleSet.Load(setName);
        foreach (var type in new[] { "home", "landing-page", "contact-page" })
        {
            var def = set.Schema.PageType(type);
            Assert.NotNull(def);
            Assert.Equal("component_picker", def!.Field("sections")?.Type);
            foreach (var c in SectionRenderer.CoreComponents) Assert.NotNull(def.Component(c));
        }
        Assert.NotNull(set.Schema.Collection("faqs"));
        Assert.Contains(set.Pages, p => p.PageType == "home");
        Assert.Contains(set.Pages, p => p.PageType == "contact-page");
    }

    [Theory]
    [InlineData("rich_text", "class=\"prose\"")]
    [InlineData("feature_grid", "class=\"feature-grid")]
    [InlineData("image_text", "class=\"split")]
    [InlineData("gallery", "class=\"gallery-grid\"")]
    [InlineData("stats", "class=\"stats\"")]
    [InlineData("quote", "<blockquote>")]
    [InlineData("cta_banner", "class=\"cta\"")]
    [InlineData("faq_list", "<details class=\"faq__item\"")]
    public async Task Core_components_have_their_own_markup(string component, string marker)
    {
        var found = 0;
        foreach (var name in SampleSet.Names)
        {
            var set = SampleSet.Load(name);
            foreach (var page in set.Pages)
            {
                if (page.Fields["sections"] is not JsonArray sections || !sections.OfType<JsonObject>().Any(s => Html.Str(s, "type") == component)) continue;
                var fields = await set.ExpandedFields(page);
                var def = set.Schema.PageType(page.PageType);
                foreach (var s in ((JsonArray)fields["sections"]!).OfType<JsonObject>().Where(s => Html.Str(s, "type") == component))
                {
                    var html = SectionRenderer.Render(s, def, set.Context());
                    Assert.Contains(marker, html);
                    found++;
                }
            }
        }
        Assert.True(found > 0, $"no sample uses {component}");
    }

    [Fact]
    public async Task Faq_list_shows_the_referenced_questions_with_anchors()
    {
        var set = SampleSet.Load("ember-and-oak");
        var page = set.Pages.Single(p => p.Slug == "faq");
        var fields = await set.ExpandedFields(page);
        var html = PageRenderer.Render(fields, set.Schema.PageType(page.PageType), page.Title, set.Context());
        var first = set.Items.First(i => i.Id == "how-fresh-is-my-coffee");
        Assert.Contains($"id=\"how-fresh-is-my-coffee\"><summary>{Html.E(Html.Str(first.Fields, "question"))}</summary>", html);
        Assert.Contains("<p>We roast on Monday", html);
    }

    [Fact]
    public async Task Set_specific_components_render_generically_with_reference_cards()
    {
        var set = SampleSet.Load("ember-and-oak");
        var home = set.Pages.Single(p => p.PageType == "home");
        var fields = await set.ExpandedFields(home);
        var html = PageRenderer.Render(fields, set.Schema.PageType("home"), home.Title, set.Context());
        Assert.Contains("data-section=\"product_highlight\"", html);
        Assert.Contains("href=\"/shop/winter-hearth-blend\"", html);
        Assert.Contains("href=\"/brew-guides/pour-over\"", html);
        Assert.Contains("href=\"/cafes/foundry-street\"", html);
    }

    [Fact]
    public void Every_field_type_is_used_by_the_samples_and_rendered()
    {
        var types = new Dictionary<string, int>();
        foreach (var name in SampleSet.Names)
        {
            var set = SampleSet.Load(name);
            foreach (var page in set.Pages)
                Walk(set.Schema.PageType(page.PageType)!, page.Fields, set.Schema.PageType(page.PageType)!.Fields, set, types);
            foreach (var item in set.Items)
                Walk(set.Schema.Collection(item.Collection)!, item.Fields, set.Schema.Collection(item.Collection)!.Fields, set, types);
        }
        string[] all = ["short_text", "long_text", "wysiwyg", "number", "date", "dropdown", "boolean", "media", "reference", "repeater", "component_picker"];
        foreach (var t in all) Assert.True(types.GetValueOrDefault(t) > 0, $"field type {t} not rendered");
    }

    private static void Walk(ContentTypeDef owner, JsonObject fields, IReadOnlyList<FieldDef> defs, SampleSet set, Dictionary<string, int> seen)
    {
        foreach (var def in defs)
        {
            var value = fields[def.Key];
            if (FieldRenderer.IsEmpty(value)) continue;
            if (def.Type == "reference")
            {
                // References render once expanded; the expander is covered by the page tests.
                seen[def.Type] = seen.GetValueOrDefault(def.Type) + 1;
                continue;
            }
            var html = FieldRenderer.Value(def, value, fields, set.Context(), owner);
            // Empty list sections (latest_posts with no posts) are omitted on purpose; a picker of only those is empty.
            var emptyListPicker = def.Type == "component_picker" && value is JsonArray secs
                && secs.OfType<JsonObject>().All(s =>
                    SectionRenderer.IsEmptyListSection(Html.Str(s, "type") ?? "", s["fields"] as JsonObject ?? new JsonObject()));
            Assert.False(string.IsNullOrEmpty(html) && !emptyListPicker, $"{owner.Key}.{def.Key} ({def.Type}) rendered nothing");
            seen[def.Type] = seen.GetValueOrDefault(def.Type) + 1;
            if (def.Type == "repeater" && value is JsonArray rows && def.Fields is { } sub)
                foreach (var r in rows.OfType<JsonObject>()) Walk(owner, r, sub, set, seen);
            if (def.Type == "component_picker" && value is JsonArray sections)
                foreach (var s in sections.OfType<JsonObject>())
                    if (owner.Component(Html.Str(s, "type") ?? "") is { } c && s["fields"] is JsonObject sf) Walk(owner, sf, c.Fields, set, seen);
        }
    }

    [Fact]
    public void Repeater_item_labels_sit_one_level_below_the_repeater_label()
    {
        // Lighthouse heading-order: a repeater labelled <h3> put its items' labels at <h5>
        var steps = new FieldDef("steps", "Steps", "repeater", Fields: [new FieldDef("title", "Title", "short_text"), new FieldDef("text", "Text", "long_text")]);
        var row = new JsonObject { ["title"] = "Listen", ["text"] = "We start with two weeks of interviews.\n\nThen a workshop." };
        var sb = new System.Text.StringBuilder();
        FieldRenderer.Fields(sb, new JsonObject { ["steps"] = new JsonArray(row) }, [steps], new RenderContext(), headingLevel: 3);
        var html = sb.ToString();
        Assert.Contains("<h3 class=\"field__label\">Steps</h3>", html);
        var levels = Regex.Matches(html, "<h([1-6])").Select(m => int.Parse(m.Groups[1].Value)).ToList();
        for (var i = 1; i < levels.Count; i++) Assert.True(levels[i] <= levels[i - 1] + 1, $"heading jumps from h{levels[i - 1]} to h{levels[i]}: {html}");
    }

    [Fact]
    public void A_process_section_reads_as_steps_not_field_plumbing()
    {
        // Northlight's "How a project runs" showed a "Steps" label, a "Text" heading per step and boxed facts
        var steps = new FieldDef("steps", "Steps", "repeater", Fields: [
            new FieldDef("title", "Title", "short_text"), new FieldDef("duration", "Duration", "short_text"),
            new FieldDef("text", "Text", "long_text"), new FieldDef("output", "Output", "short_text")]);
        var row = new JsonObject { ["title"] = "Listen", ["duration"] = "Weeks 1 to 3", ["text"] = "Interviews with your leadership.", ["output"] = "Research summary" };
        var sb = new System.Text.StringBuilder();
        FieldRenderer.Fields(sb, new JsonObject { ["steps"] = new JsonArray(row) }, [steps], new RenderContext(), headingLevel: 3, labelReferences: false);
        var html = sb.ToString();
        Assert.DoesNotContain(">Steps<", html);
        Assert.DoesNotContain(">Text<", html);
        Assert.Contains("<p class=\"repeater__title\">Listen</p><p>Interviews with your leadership.</p><dl class=\"facts facts--inline\"><div><dt>Duration</dt><dd>Weeks 1 to 3</dd></div><div><dt>Output</dt><dd>Research summary</dd></div></dl>", html);
    }

    [Fact]
    public void Scalar_field_types_render_sensibly()
    {
        var ctx = new RenderContext();
        Assert.Equal("Yes", FieldRenderer.Value(new FieldDef("in_stock", "In stock", "boolean"), JsonValue.Create(true), null, ctx));
        Assert.Equal("No", FieldRenderer.Value(new FieldDef("in_stock", "In stock", "boolean"), JsonValue.Create(false), null, ctx));
        Assert.Matches("^1.?700$", FieldRenderer.Value(new FieldDef("altitude_m", "Altitude", "number"), JsonValue.Create(1700), null, ctx));
        Assert.Equal("2.5", FieldRenderer.Value(new FieldDef("ratio", "Ratio", "number"), JsonValue.Create(2.5), null, ctx));
        Assert.Equal("<time datetime=\"2026-05-20\">20 May 2026</time>", FieldRenderer.Value(new FieldDef("d", "Date", "date"), JsonValue.Create("2026-05-20"), null, ctx));
        Assert.Contains("Sugarcane decaf", FieldRenderer.Value(new FieldDef("process", "Process", "dropdown"), JsonValue.Create("sugarcane-decaf"), null, ctx));
        Assert.Equal("<p>a &lt;b&gt;<br>c</p><p>d</p>", FieldRenderer.Value(new FieldDef("t", "T", "long_text"), JsonValue.Create("a <b>\nc\n\nd"), null, ctx));
        Assert.Equal("<ul class=\"chips\"><li>milk chocolate</li><li>apple</li></ul>",
            FieldRenderer.Value(new FieldDef("notes", "Notes", "short_text", Multiple: true), new JsonArray("milk chocolate", "apple"), null, ctx));
        var fr = new RenderContext { Locale = "fr" };
        Assert.Equal("Oui", FieldRenderer.Value(new FieldDef("b", "B", "boolean"), JsonValue.Create(true), null, fr));
    }

    [Fact]
    public void Text_is_encoded_and_unsafe_links_are_dropped()
    {
        var f = new JsonObject
        {
            ["heading"] = "<script>alert(1)</script>",
            ["button_label"] = "Go",
            ["button_url"] = "javascript:alert(1)",
        };
        var html = SectionRenderer.Render(new JsonObject { ["type"] = "cta_banner", ["fields"] = f }, null, new RenderContext());
        Assert.DoesNotContain("<script>", html);
        Assert.DoesNotContain("javascript:", html);
        Assert.Contains("&lt;script&gt;", html);
    }

    [Fact]
    public void Images_have_size_alt_and_lazy_loading_below_the_fold()
    {
        var ctx = new RenderContext { Images = new ImageCatalog(new Dictionary<string, (int, int)> { ["https://m/a.jpg"] = (1600, 1200) }) };
        var first = Img.Tag("https://m/a.jpg", "A", ctx);
        var second = Img.Tag("https://m/b.jpg", "B", ctx);
        Assert.Contains("width=\"1600\" height=\"1200\" loading=\"eager\" fetchpriority=\"high\"", first);
        Assert.Contains("loading=\"lazy\"", second);
        Assert.Contains("class=\"img-cover\"", second);
        Assert.Contains("alt=\"B\"", second);
    }

    [Fact]
    public void Unknown_schema_falls_back_to_inferred_field_types()
    {
        var fields = JsonNode.Parse("""
            { "headline": "Hi", "body": "<p>x</p>", "count": 3, "when": "2026-01-02", "ok": true,
              "photo": "https://m/p.jpg", "steps": [{ "title": "One", "text": "Do it" }] }
            """)!.AsObject();
        var html = PageRenderer.Render(fields, null, "Fallback", new RenderContext());
        Assert.Contains("<h1>Hi</h1>", html);
        Assert.Contains("<div class=\"prose\"><p>x</p></div>", html);
        Assert.Contains("<time datetime=\"2026-01-02\">", html);
        Assert.Contains("class=\"repeater\"", html);
        Assert.Contains("src=\"https://m/p.jpg\"", html);
    }

    [Fact]
    public void Localized_context_prefixes_site_links_only()
    {
        var ctx = new RenderContext { Locale = "fr", LocalePrefix = "/fr" };
        Assert.Equal("/fr/shop", ctx.Href("/shop"));
        Assert.Equal("/fr", ctx.Href("/"));
        Assert.Equal("/fr/shop", ctx.Href("/fr/shop"));
        Assert.Equal("https://x.example/", ctx.Href("https://x.example/"));
    }

    private static void AssertCleanHtml(string html)
    {
        Assert.DoesNotContain("media:", html);
        Assert.DoesNotContain("@page/", html);
        foreach (Match img in ImgTag().Matches(html))
        {
            Assert.Contains(" alt=\"", img.Value);
            Assert.Matches("width=\"\\d+\" height=\"\\d+\"", img.Value);
        }
    }

    [GeneratedRegex("<h1[ >]")] private static partial Regex H1();
    [GeneratedRegex("<section [^>]*data-section=\"")] private static partial Regex SectionAttr();
    [GeneratedRegex("<img [^>]*>")] private static partial Regex ImgTag();
}
