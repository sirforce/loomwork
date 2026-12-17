using System.Text.Json.Nodes;
using Loomwork.Starter.Theming;
using Microsoft.Extensions.Logging;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Site themes (spec 060): the C# port of theme.ts. Mirrors starters/nextjs/tests/unit/theme.test.ts, plus exact values
/// produced by the TypeScript core, so both give the same result for the same setting.
/// </summary>
public sealed class ThemeTests
{
    private const string EmberJson = """
    {
      "mode": "light",
      "colors": { "background": "#F6EFE6", "surface": "#FFFDF9", "text": "#2B1A12", "muted": "#6B5A4E", "primary": "#B8501C", "on_primary": "#FFFFFF", "accent": "#5E7B5A", "border": "#E4D8CA" },
      "dark": { "background": "#1A120D", "surface": "#241912", "text": "#F6EFE6", "muted": "#C2B2A4", "primary": "#E07A45", "on_primary": "#1A120D", "accent": "#9DB896", "border": "#3A2A20" },
      "fonts": { "heading": "fraunces", "body": "inter" },
      "radius": "soft", "header": "centered", "hero": "split", "cards": "elevated", "buttons": "rounded", "density": "comfortable"
    }
    """;

    private static JsonObject Ember(Action<JsonObject>? change = null)
    {
        var o = JsonNode.Parse(EmberJson)!.AsObject();
        change?.Invoke(o);
        return o;
    }

    private static ResolvedTheme R(string json) => SiteTheme.Resolve(JsonNode.Parse(json))!;
    private static Dictionary<string, string> D(IEnumerable<KeyValuePair<string, string>> kv) => kv.ToDictionary(p => p.Key, p => p.Value);

    internal static JsonNode? SampleTheme(string name) =>
        JsonNode.Parse(File.ReadAllText(Path.Combine(SampleSet.RepoRoot(), "samples", name, "content", "pack.json")))!["site"]!["theme"];

    // --- resolve -------------------------------------------------------------------------------------------------

    [Fact]
    public void Returns_null_when_the_site_has_no_theme()
    {
        Assert.Null(SiteTheme.Resolve(null));
        Assert.Null(SiteTheme.Resolve(JsonValue.Create("blue")));
        Assert.Null(SiteTheme.Resolve(new JsonArray()));
    }

    [Fact]
    public void Keeps_every_valid_key()
    {
        var t = SiteTheme.Resolve(Ember())!;
        Assert.Equal("light", t.Mode);
        Assert.Equal("#b8501c", t.Light.Primary);
        Assert.Equal("#1a120d", t.Dark.Background);
        Assert.Equal(("fraunces", "inter"), (t.HeadingFont, t.BodyFont));
        Assert.Equal(["centered", "split", "elevated", "rounded", "soft", "comfortable"], [t.Header, t.Hero, t.Cards, t.Buttons, t.Radius, t.Density]);
        Assert.Empty(t.Warnings);
    }

    [Fact]
    public void Fills_missing_keys_from_the_defaults_and_ignores_invalid_values_with_a_warning()
    {
        var t = R("""{ "header": "sideways", "colors": { "primary": "red", "accent": "#123456" }, "fonts": { "heading": "comic-sans" } }""");
        Assert.Equal(SiteTheme.Default.Header, t.Header);
        Assert.Equal(SiteTheme.Default.Light.Primary, t.Light.Primary);
        Assert.Equal("#123456", t.Light.Accent);
        Assert.Null(t.HeadingFont);
        var all = string.Join("\n", t.Warnings);
        Assert.Contains("header", all);
        Assert.Contains("colors.primary", all);
        Assert.Contains("comic-sans", all);
        Assert.Equal("header: \"sideways\" is not one of inline, centered, masthead, minimal; using inline", t.Warnings.Last());
    }

    [Fact]
    public void Nudges_failing_contrast_pairs_to_AA_and_warns_exactly_as_theme_ts()
    {
        var t = R("""{ "colors": { "background": "#ffffff", "surface": "#ffffff", "text": "#bbbbbb", "muted": "#cccccc", "primary": "#ffcc00", "on_primary": "#ffffff" } }""");
        Assert.True(SiteTheme.ContrastRatio(t.Light.Text, t.Light.Background) >= 4.5);
        Assert.True(SiteTheme.ContrastRatio(t.Light.Text, t.Light.Surface) >= 4.5);
        Assert.True(SiteTheme.ContrastRatio(t.Light.Muted, t.Light.Background) >= 4.5);
        Assert.True(SiteTheme.ContrastRatio(t.Light.OnPrimary, t.Light.Primary) >= 4.5);
        Assert.Equal("#ffffff", t.Light.OnPrimary);
        // The TypeScript core's output for the same input
        Assert.Equal(("#767676", "#757575", "#8f7200"), (t.Light.Text, t.Light.Muted, t.Light.Primary));
        Assert.Equal(
            [
                "colors: text on background is 1.91:1 (below 4.5:1); text #bbbbbb adjusted to #767676",
                "colors: on primary on primary is 1.51:1 (below 4.5:1); primary #ffcc00 adjusted to #8f7200",
                "colors: muted on background is 1.60:1 (below 4.5:1); muted #cccccc adjusted to #757575",
            ],
            t.Warnings);
    }

    [Theory]
    [InlineData("ember-and-oak")]
    [InlineData("wayfarer-journal")]
    [InlineData("harbor-table")]
    [InlineData("relay")]
    [InlineData("northlight-studio")]
    [InlineData("halcyon-hart")]
    [InlineData("volta")]
    [InlineData("loomwork-site")]
    public void Every_sample_theme_passes_unchanged(string name)
    {
        var t = SiteTheme.Resolve(SampleTheme(name));
        Assert.NotNull(t);
        Assert.Empty(t.Warnings);
    }

    // --- colour maths --------------------------------------------------------------------------------------------

    [Fact]
    public void Colour_maths_match_WCAG_and_theme_ts()
    {
        Assert.Equal(21, SiteTheme.ContrastRatio("#000000", "#ffffff"), 5);
        Assert.Equal(4.48, SiteTheme.ContrastRatio("#777777", "#ffffff"), 2);
        Assert.Equal("#808080", SiteTheme.MixColors("#000000", "#ffffff", 0.5));
        Assert.Equal("#102030", SiteTheme.MixColors("#102030", "#102030", 0.3));
        Assert.Equal("#2f3faa", SiteTheme.MixColors("#3346c4", "#1a1d23", 0.16));

        var c = SiteTheme.NudgeForContrast("#777777", "#ffffff");
        Assert.InRange(SiteTheme.ContrastRatio(c, "#ffffff"), 4.5, 4.7);
        Assert.Equal("#767676", c);
        Assert.Equal("#eb1800", SiteTheme.NudgeForContrast("#ff4f3b", "#ffffff"));
        Assert.Equal("#000000", SiteTheme.NudgeForContrast("#000000", "#ffffff"));
    }

    // --- tokens --------------------------------------------------------------------------------------------------

    [Fact]
    public void Tokens_emit_the_palette_and_derived_tokens()
    {
        var t = SiteTheme.Resolve(Ember())!;
        var tokens = D(SiteTheme.Tokens(t.Light));
        Assert.Equal("#f6efe6", tokens["--lw-bg"]);
        Assert.Equal("#fffdf9", tokens["--lw-surface"]);
        Assert.Equal("#2b1a12", tokens["--lw-text"]);
        Assert.Equal("#6b5a4e", tokens["--lw-muted"]);
        Assert.Equal("#b8501c", tokens["--lw-primary"]);
        Assert.Equal("#ffffff", tokens["--lw-on-primary"]);
        Assert.Equal("#5e7b5a", tokens["--lw-accent"]);
        Assert.Equal("#e4d8ca", tokens["--lw-border"]);
        Assert.True(SiteTheme.ContrastRatio(tokens["--lw-on-primary"], tokens["--lw-primary-hover"]) >= 4.5);
        Assert.True(SiteTheme.ContrastRatio(tokens["--lw-link"], tokens["--lw-bg"]) >= 4.5);
        Assert.True(SiteTheme.ContrastRatio(tokens["--lw-focus"], tokens["--lw-bg"]) >= 3);
        Assert.True(SiteTheme.ContrastRatio(tokens["--lw-on-accent"], t.Light.Accent) >= 4.5);

        // Derived values exactly as the TypeScript core computes them
        Assert.Equal("#f4f2ed", tokens["--lw-surface-2"]);
        Assert.Equal("#a1471a", tokens["--lw-primary-hover"]);
        Assert.Equal("#efdcce", tokens["--lw-primary-soft"]);
        Assert.Equal("#b44e1b", tokens["--lw-link"]);
        Assert.Equal("#b3261e", tokens["--lw-danger"]);
        var dark = D(SiteTheme.Tokens(t.Dark));
        Assert.Equal("#e48d5f", dark["--lw-primary-hover"]);
        Assert.Equal("#321e14", dark["--lw-primary-soft"]);
        Assert.Equal("#df4941", dark["--lw-danger"]);
        Assert.Equal("#000000", dark["--lw-on-accent"]);
    }

    [Fact]
    public void Northlight_tokens_and_scale_match_theme_ts()
    {
        var t = SiteTheme.Resolve(SampleTheme("northlight-studio"))!;
        Assert.Equal(
            """{"--lw-bg":"#ffffff","--lw-surface":"#f4f4f4","--lw-surface-2":"#e8e8e8","--lw-text":"#0a0a0a","--lw-muted":"#5e5e5e","--lw-primary":"#0a0a0a","--lw-on-primary":"#ffffff","--lw-primary-hover":"#0a0a0a","--lw-primary-soft":"#e2e2e2","--lw-link":"#0a0a0a","--lw-accent":"#ff4f3b","--lw-on-accent":"#000000","--lw-border":"#0a0a0a","--lw-focus":"#0a0a0a","--lw-danger":"#b3261e","--lw-banner-info-bg":"#dddddd","--lw-banner-info-fg":"#0a0a0a","--lw-banner-info-accent":"#0a0a0a","--lw-banner-success-bg":"#e0ece3","--lw-banner-success-fg":"#0a0a0a","--lw-banner-success-accent":"#1f7a3a","--lw-banner-warning-bg":"#f3e3d8","--lw-banner-warning-fg":"#0a0a0a","--lw-banner-warning-accent":"#b45309","--lw-banner-critical-bg":"#b3261e","--lw-banner-critical-fg":"#ffffff","--lw-banner-critical-accent":"#ffffff"}""",
            Json(SiteTheme.Tokens(t.Light)));
        Assert.Equal(
            """{"--lw-bg":"#0a0a0a","--lw-surface":"#151515","--lw-surface-2":"#202020","--lw-text":"#fafafa","--lw-muted":"#a3a3a3","--lw-primary":"#fafafa","--lw-on-primary":"#0a0a0a","--lw-primary-hover":"#fafafa","--lw-primary-soft":"#272727","--lw-link":"#fafafa","--lw-accent":"#ff6a58","--lw-on-accent":"#000000","--lw-border":"#fafafa","--lw-focus":"#fafafa","--lw-danger":"#dd3d34","--lw-banner-info-bg":"#2c2c2c","--lw-banner-info-fg":"#fafafa","--lw-banner-info-accent":"#fafafa","--lw-banner-success-bg":"#0d1a11","--lw-banner-success-fg":"#fafafa","--lw-banner-success-accent":"#1f7a3a","--lw-banner-warning-bg":"#25160a","--lw-banner-warning-fg":"#fafafa","--lw-banner-warning-accent":"#b45309","--lw-banner-critical-bg":"#b3261e","--lw-banner-critical-fg":"#ffffff","--lw-banner-critical-accent":"#ffffff"}""",
            Json(SiteTheme.Tokens(t.Dark)));
        Assert.Equal(
            """{"--lw-radius-sm":"0px","--lw-radius":"0px","--lw-radius-lg":"0px","--lw-radius-button":"0px","--lw-density":"1.3","--lw-space":"1.3rem","--lw-heading-weight":"700","--lw-heading-tracking":"-0.01em","--lw-ink":"#0a0a0a","--lw-ink-2":"#151515","--lw-ink-border":"#fafafa","--lw-paper":"#fafafa","--lw-paper-muted":"#a3a3a3","--lw-glow":"#fafafa","--lw-on-glow":"#0a0a0a","--lw-glow-link":"#fafafa","--lw-font-heading":"'Syne', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif","--lw-font-body":"'Archivo', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"}""",
            Json(SiteTheme.Scale(t)));
    }

    private static string Json(IEnumerable<KeyValuePair<string, string>> kv)
    {
        var o = new JsonObject();
        foreach (var (k, v) in kv) o[k] = v;
        return o.ToJsonString(new System.Text.Json.JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
    }

    // --- attributes ----------------------------------------------------------------------------------------------

    [Fact]
    public void Attributes_select_the_variants_on_html()
    {
        Assert.Equal(
            new Dictionary<string, string>
            {
                ["data-lw-theme"] = "",
                ["data-theme-mode"] = "light",
                ["data-theme-header"] = "centered",
                ["data-theme-hero"] = "split",
                ["data-theme-cards"] = "elevated",
                ["data-theme-buttons"] = "rounded",
                ["data-theme-radius"] = "soft",
                ["data-theme-density"] = "comfortable",
            },
            D(SiteTheme.Attributes(SiteTheme.Resolve(Ember()))));
        Assert.Empty(SiteTheme.Attributes(null));
    }

    // --- css -----------------------------------------------------------------------------------------------------

    [Fact]
    public void Css_is_empty_without_a_theme() => Assert.Equal("", SiteTheme.Css(null));

    [Fact]
    public void Css_light_mode_has_light_tokens_by_default_and_dark_only_when_chosen()
    {
        var css = SiteTheme.Css(SiteTheme.Resolve(Ember()));
        Assert.Contains("html:root{", css);
        Assert.Contains("--lw-bg:#f6efe6", css);
        Assert.Contains("color-scheme:light", css);
        Assert.Contains("html:root[data-scheme=\"dark\"]{", css);
        Assert.DoesNotContain("prefers-color-scheme", css);
        Assert.DoesNotContain("<", css);
    }

    [Fact]
    public void Css_dark_mode_has_dark_tokens_by_default()
    {
        var css = SiteTheme.Css(SiteTheme.Resolve(Ember(o => o["mode"] = "dark")));
        Assert.Matches(@"html:root\{[^}]*--lw-bg:#1a120d", css);
        Assert.Contains("html:root[data-scheme=\"light\"]{", css);
    }

    [Fact]
    public void Css_auto_mode_follows_the_device_unless_the_visitor_chose()
    {
        var css = SiteTheme.Css(SiteTheme.Resolve(Ember(o => o["mode"] = "auto")), schemeAttribute: "data-theme");
        Assert.Contains("@media (prefers-color-scheme: dark){html:root:not([data-theme=\"light\"]){", css);
        Assert.Contains("html:root[data-theme=\"dark\"]{", css);
    }

    [Fact]
    public void Css_declares_only_the_two_families_in_use()
    {
        var css = SiteTheme.Css(SiteTheme.Resolve(Ember()), fontBase: "/fonts");
        Assert.Contains("font-family:'Fraunces'", css);
        Assert.Contains("font-family:'Inter'", css);
        Assert.DoesNotContain("Syne", css);
        Assert.Contains("url(/fonts/fraunces-latin-700-normal.woff2) format(\"woff2\")", css);
        Assert.Contains("font-display:swap", css);
        Assert.Matches("--lw-font-heading:'Fraunces',", css);
        Assert.Matches("--lw-font-body:'Inter',", css);
    }

    [Fact]
    public void Css_carries_the_radius_and_density_scales()
    {
        var css = SiteTheme.Css(R("""{ "radius": "none", "density": "spacious" }"""));
        Assert.Contains("--lw-radius:0px", css);
        Assert.Contains("--lw-density:1.3", css);
        Assert.DoesNotContain("--lw-font-heading", css);
    }

    [Fact]
    public void Northlight_css_is_identical_to_theme_ts()
    {
        var css = SiteTheme.Css(SiteTheme.Resolve(SampleTheme("northlight-studio")));
        var lines = css.Split('\n');
        Assert.Equal(8, lines.Length);
        Assert.Equal("@font-face{font-family:'Syne';font-style:normal;font-weight:400;font-display:swap;src:url(/fonts/syne-latin-400-normal.woff2) format(\"woff2\")}", lines[0]);
        Assert.Equal("@font-face{font-family:'Archivo';font-style:normal;font-weight:700;font-display:swap;src:url(/fonts/archivo-latin-700-normal.woff2) format(\"woff2\")}", lines[5]);
        Assert.Equal(
            "html:root{--lw-radius-sm:0px;--lw-radius:0px;--lw-radius-lg:0px;--lw-radius-button:0px;--lw-density:1.3;--lw-space:1.3rem;--lw-heading-weight:700;--lw-heading-tracking:-0.01em;--lw-ink:#0a0a0a;--lw-ink-2:#151515;--lw-ink-border:#fafafa;--lw-paper:#fafafa;--lw-paper-muted:#a3a3a3;--lw-glow:#fafafa;--lw-on-glow:#0a0a0a;--lw-glow-link:#fafafa;--lw-font-heading:'Syne', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;--lw-font-body:'Archivo', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;--lw-bg:#ffffff;--lw-surface:#f4f4f4;--lw-surface-2:#e8e8e8;--lw-text:#0a0a0a;--lw-muted:#5e5e5e;--lw-primary:#0a0a0a;--lw-on-primary:#ffffff;--lw-primary-hover:#0a0a0a;--lw-primary-soft:#e2e2e2;--lw-link:#0a0a0a;--lw-accent:#ff4f3b;--lw-on-accent:#000000;--lw-border:#0a0a0a;--lw-focus:#0a0a0a;--lw-danger:#b3261e;--lw-banner-info-bg:#dddddd;--lw-banner-info-fg:#0a0a0a;--lw-banner-info-accent:#0a0a0a;--lw-banner-success-bg:#e0ece3;--lw-banner-success-fg:#0a0a0a;--lw-banner-success-accent:#1f7a3a;--lw-banner-warning-bg:#f3e3d8;--lw-banner-warning-fg:#0a0a0a;--lw-banner-warning-accent:#b45309;--lw-banner-critical-bg:#b3261e;--lw-banner-critical-fg:#ffffff;--lw-banner-critical-accent:#ffffff;color-scheme:light}",
            lines[6]);
        Assert.Equal(
            "html:root[data-scheme=\"dark\"]{--lw-bg:#0a0a0a;--lw-surface:#151515;--lw-surface-2:#202020;--lw-text:#fafafa;--lw-muted:#a3a3a3;--lw-primary:#fafafa;--lw-on-primary:#0a0a0a;--lw-primary-hover:#fafafa;--lw-primary-soft:#272727;--lw-link:#fafafa;--lw-accent:#ff6a58;--lw-on-accent:#000000;--lw-border:#fafafa;--lw-focus:#fafafa;--lw-danger:#dd3d34;--lw-banner-info-bg:#2c2c2c;--lw-banner-info-fg:#fafafa;--lw-banner-info-accent:#fafafa;--lw-banner-success-bg:#0d1a11;--lw-banner-success-fg:#fafafa;--lw-banner-success-accent:#1f7a3a;--lw-banner-warning-bg:#25160a;--lw-banner-warning-fg:#fafafa;--lw-banner-warning-accent:#b45309;--lw-banner-critical-bg:#b3261e;--lw-banner-critical-fg:#ffffff;--lw-banner-critical-accent:#ffffff;color-scheme:dark}",
            lines[7]);
    }

    [Fact]
    public void Always_dark_sections_get_the_dark_palette_and_single_weight_faces_no_faux_bold()
    {
        var t = SiteTheme.Resolve(Ember(o => o["fonts"] = new JsonObject { ["heading"] = "bebas-neue", ["body"] = "dm-sans" }))!;
        var scale = D(SiteTheme.Scale(t));
        Assert.Equal("#1a120d", scale["--lw-ink"]);
        Assert.Equal("#f6efe6", scale["--lw-paper"]);
        Assert.Equal("#e07a45", scale["--lw-glow"]);
        Assert.Equal("400", scale["--lw-heading-weight"]);
        Assert.Equal("0.02em", scale["--lw-heading-tracking"]);
        Assert.Equal("700", D(SiteTheme.Scale(SiteTheme.Resolve(Ember())!))["--lw-heading-weight"]);
    }

    // --- fonts ---------------------------------------------------------------------------------------------------

    [Fact]
    public void Fonts_load_400_600_700_where_they_exist_and_dedupe()
    {
        var faces = SiteTheme.FontFaces(R("""{ "fonts": { "heading": "bebas-neue", "body": "dm-sans" } }"""));
        Assert.Equal(["Bebas Neue 400", "DM Sans 400", "DM Sans 600", "DM Sans 700"], faces.Select(f => $"{f.Family} {f.Weight}"));
        Assert.Equal(3, SiteTheme.FontFaces(R("""{ "fonts": { "heading": "inter", "body": "inter" } }""")).Count);
    }

    [Fact]
    public void Preloads_the_heading_weight_and_body_regular()
    {
        Assert.Equal(["/fonts/fraunces-latin-700-normal.woff2", "/fonts/inter-latin-400-normal.woff2"], SiteTheme.Preloads(SiteTheme.Resolve(Ember()), "/fonts"));
        Assert.Empty(SiteTheme.Preloads(null));
    }

    [Fact]
    public void Every_font_file_is_vendored_into_wwwroot_with_its_licence()
    {
        Assert.Contains(SiteTheme.FontFile("syne", 700), SiteTheme.FontFiles);
        Assert.Contains(SiteTheme.FontFile("anton", 400), SiteTheme.FontFiles);
        Assert.DoesNotContain(SiteTheme.FontFile("anton", 700), SiteTheme.FontFiles);
        Assert.Equal(16 * 3 - 6, SiteTheme.FontFiles.Count);
        var dir = Path.Combine(SampleSet.RepoRoot(), "starters", "aspnetcore", "src", "Loomwork.Starter", "wwwroot", "fonts");
        foreach (var file in SiteTheme.FontFiles)
        {
            Assert.True(File.Exists(Path.Combine(dir, file)), file);
            // woff2 signature
            Assert.Equal("wOF2", System.Text.Encoding.ASCII.GetString(File.ReadAllBytes(Path.Combine(dir, file)), 0, 4));
        }
        foreach (var font in SiteTheme.Fonts) Assert.True(File.Exists(Path.Combine(dir, $"{font}-LICENSE.txt")), font);
    }

    // --- theme colours, manifest, warnings -----------------------------------------------------------------------

    [Fact]
    public void Theme_colours_follow_the_mode()
    {
        Assert.Equal([new ThemeColor(null, "#f6efe6")], SiteTheme.Colors(SiteTheme.Resolve(Ember())));
        Assert.Equal([new ThemeColor(null, "#1a120d")], SiteTheme.Colors(SiteTheme.Resolve(Ember(o => o["mode"] = "dark"))));
        Assert.Equal(
            [new ThemeColor("(prefers-color-scheme: light)", "#f6efe6"), new ThemeColor("(prefers-color-scheme: dark)", "#1a120d")],
            SiteTheme.Colors(SiteTheme.Resolve(Ember(o => o["mode"] = "auto"))));
        Assert.Empty(SiteTheme.Colors(null));
        Assert.Equal("light", SiteTheme.ColorScheme(SiteTheme.Resolve(Ember())));
        Assert.Equal("light dark", SiteTheme.ColorScheme(null));
    }

    [Fact]
    public void Manifest_takes_the_colours_of_the_default_scheme()
    {
        var m = SiteTheme.Manifest(SiteTheme.Resolve(Ember(o => o["mode"] = "dark")), "Ember & Oak", icon: "/favicon.svg");
        Assert.Equal("Ember & Oak", (string?)m["name"]);
        Assert.Equal("#1a120d", (string?)m["background_color"]);
        Assert.Equal("#1a120d", (string?)m["theme_color"]);
        Assert.Equal("""[{"src":"/favicon.svg","sizes":"any"}]""", m["icons"]!.ToJsonString());
        var none = SiteTheme.Manifest(null, "Site");
        Assert.Equal("#ffffff", (string?)none["background_color"]);
        Assert.Empty(none["icons"]!.AsArray());
    }

    private sealed class ListLogger : ILogger
    {
        public List<string> Lines { get; } = [];
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
            Lines.Add(formatter(state, exception));
    }

    [Fact]
    public void Warnings_are_logged_once_each_in_development_only()
    {
        var log = new ListLogger();
        var t = R("""{ "colors": { "text": "#ededed" } }""");
        Assert.NotEmpty(t.Warnings);
        SiteTheme.WarnInDevelopment(t, false, log);
        Assert.Empty(log.Lines);
        SiteTheme.WarnInDevelopment(t, true, log);
        SiteTheme.WarnInDevelopment(t, true, log);
        Assert.Equal(t.Warnings.Count, log.Lines.Count);
        Assert.StartsWith("[loomwork] site theme: colors: text on background", log.Lines[0]);
    }
}
