using System.Text.Json.Nodes;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Presentation settings are not content: columns, layout, frame and show_* switches never render as facts, eyebrows
/// and announcements show in the hero, captions sit under their image, logos form a grid and icons are never cropped.
/// </summary>
public sealed class PresentationSettingsTests
{
    private static async Task<string> Home(string set)
    {
        var s = SampleSet.Load(set);
        var page = s.Pages.First(p => p.PageType == "home");
        return PageRenderer.Render(await s.ExpandedFields(page), s.Schema.PageType(page.PageType), page.Title, s.Context());
    }

    [Fact]
    public void Settings_are_never_facts_but_a_list_under_a_setting_key_is_content()
    {
        var fields = new JsonObject { ["columns"] = "3", ["layout"] = "grid", ["show_map"] = true, ["name"] = "Kept" };
        var defs = new List<FieldDef>
        {
            new("columns", "Columns", "short_text"),
            new("layout", "Layout", "dropdown"),
            new("show_map", "Show map", "boolean"),
            new("name", "Name", "short_text"),
        };
        var sb = new System.Text.StringBuilder();
        FieldRenderer.Fields(sb, fields, defs, TestContext());
        Assert.Equal("<dl class=\"facts\"><div><dt>Name</dt><dd>Kept</dd></div></dl>", sb.ToString());
        Assert.True(FieldRenderer.IsSetting("columns", JsonValue.Create("3")));
        Assert.False(FieldRenderer.IsSetting("columns", new JsonArray("Free", "Team")));
    }

    [Fact]
    public async Task Northlight_eyebrow_caption_and_logo_grid()
    {
        var html = await Home("northlight-studio");
        Assert.DoesNotContain("<dt>Hero eyebrow</dt>", html);
        Assert.DoesNotContain("<dt>Caption</dt>", html);
        Assert.DoesNotContain("<dt>Layout</dt>", html);
        Assert.Matches("<p class=\"eyebrow\">Independent design studio since 2015</p><h1>", html);
        Assert.Matches("<div class=\"gallery-grid logo-grid\"", html);
        Assert.Matches("data-section=\"case_study_grid\" data-layout=\"featured\"", html);
    }

    [Fact]
    public async Task Harbor_announcement_is_a_banner()
    {
        var html = await Home("harbor-table");
        Assert.DoesNotContain("<dt>Announcement</dt>", html);
        Assert.Matches("<p class=\"announcement\" role=\"note\">Clambake tickets go on sale", html);
    }

    [Fact]
    public async Task Relay_captions_layout_and_icons()
    {
        var html = await Home("relay");
        Assert.DoesNotContain("<dt>Layout</dt>", html);
        Assert.DoesNotContain("<dt>Frame</dt>", html);
        Assert.DoesNotContain("<dt>Caption</dt>", html);
        Assert.Matches("<figcaption>Shifts, swaps, open shifts", html);
        Assert.Contains("card__image card__image--icon", html);
    }

    [Fact]
    public async Task Wayfarer_columns_set_the_grid()
    {
        var html = await Home("wayfarer-journal");
        Assert.DoesNotContain("<dt>Columns</dt>", html);
        Assert.Contains("data-section=\"destination_grid\" data-columns=\"3\"", html);
    }

    private static RenderContext TestContext() => SampleSet.Load("relay").Context();
}

/// <summary>Links a visitor taps on a post page (its category and its author) have 44px targets.</summary>
public sealed class PostLinkTargetTests
{
    [Fact]
    public void Post_category_and_author_links_have_44px_targets()
    {
        var dir = AppContext.BaseDirectory;
        while (!File.Exists(Path.Combine(dir, "Loomwork.Starter.slnx"))) dir = Path.GetDirectoryName(dir)!;
        var css = File.ReadAllText(Path.Combine(dir, "src", "Loomwork.Starter", "wwwroot", "css", "site.css"));
        var rule = css.Split('\n').Single(l => l.Contains(".facts dd a") && l.Contains("min-height: 44px"));
        Assert.Contains(".post__kicker a", rule);
        Assert.Contains(".post__meta a", rule);
    }
}
