using System.Collections.Concurrent;
using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;

namespace Loomwork.Starter.Theming;

/// <summary>A palette for one colour scheme (every value a lower-case #rrggbb).</summary>
public sealed record ThemePalette(string Background, string Surface, string Text, string Muted, string Primary, string OnPrimary, string Accent, string Border)
{
    internal static readonly string[] Keys = ["background", "surface", "text", "muted", "primary", "on_primary", "accent", "border"];

    internal string Get(string key) => key switch
    {
        "background" => Background,
        "surface" => Surface,
        "text" => Text,
        "muted" => Muted,
        "primary" => Primary,
        "on_primary" => OnPrimary,
        "accent" => Accent,
        "border" => Border,
        _ => throw new ArgumentOutOfRangeException(nameof(key)),
    };

    internal ThemePalette With(string key, string value) => key switch
    {
        "background" => this with { Background = value },
        "surface" => this with { Surface = value },
        "text" => this with { Text = value },
        "muted" => this with { Muted = value },
        "primary" => this with { Primary = value },
        "on_primary" => this with { OnPrimary = value },
        "accent" => this with { Accent = value },
        "border" => this with { Border = value },
        _ => throw new ArgumentOutOfRangeException(nameof(key)),
    };
}

/// <summary>A validated theme with every key filled in (the C# twin of the JavaScript starters' <c>ResolvedTheme</c>).</summary>
public sealed record ResolvedTheme
{
    public required string Mode { get; init; }
    public required ThemePalette Light { get; init; }
    public required ThemePalette Dark { get; init; }
    public string? HeadingFont { get; init; }
    public string? BodyFont { get; init; }
    public required string Radius { get; init; }
    public required string Header { get; init; }
    public required string Hero { get; init; }
    public required string Cards { get; init; }
    public required string Buttons { get; init; }
    public required string Density { get; init; }
    /// <summary>What was ignored or adjusted (logged in development).</summary>
    public IReadOnlyList<string> Warnings { get; init; } = [];
}

/// <summary>A font file the page declares with <c>@font-face</c>.</summary>
public sealed record ThemeFontFace(string Font, string Family, int Weight, string Url);

/// <summary>A <c>&lt;meta name="theme-color"&gt;</c> entry.</summary>
public sealed record ThemeColor(string? Media, string Content);

/// <summary>
/// Site themes (spec 060): the look set in the CMS (<c>settings.site.theme</c>) turned into CSS. A port of the JavaScript
/// starters' pure <c>theme.ts</c>, with the same results (validation and defaults, the contrast nudge, tokens, scale,
/// attributes, fonts, theme colours, manifest and stylesheet text).
/// <list type="bullet">
/// <item><see cref="Resolve"/> validates the setting, fills the gaps from <see cref="Default"/> and guards contrast: a
/// pair below WCAG AA has one colour's lightness nudged until it passes, with a warning. No theme → <c>null</c>, and
/// the starter's own stylesheet look applies unchanged.</item>
/// <item><see cref="Css"/> is the theme stylesheet (served at <c>/theme.css</c>): the self-hosted <c>@font-face</c>
/// rules for the (at most two) families in use, and the <c>--lw-*</c> custom properties for both colour schemes.
/// <c>wwwroot/css/theme.css</c> maps the starter's own variables onto them under <c>html[data-lw-theme]</c>.</item>
/// <item><see cref="Attributes"/> go on <c>&lt;html&gt;</c> and select the variant CSS; the markup never changes.</item>
/// </list>
/// Fonts are SIL OFL families from <c>@fontsource</c>, vendored unmodified into <c>wwwroot/fonts</c>
/// (<c>scripts/vendor-fonts.mjs</c>): latin subset, weights 400/600/700 where the family has them. No font CDN.
/// </summary>
public static class SiteTheme
{
    public static readonly string[] Fonts =
    [
        "inter", "dm-sans", "ibm-plex-sans", "space-grotesk", "sora", "archivo", "syne",
        "fraunces", "playfair-display", "source-serif-4", "cormorant-garamond", "dm-serif-display",
        "bebas-neue", "anton", "oswald", "jetbrains-mono",
    ];

    public static readonly ResolvedTheme Default = new()
    {
        Mode = "auto",
        Light = new("#ffffff", "#f5f6f8", "#1a1d23", "#555b66", "#3346c4", "#ffffff", "#0f766e", "#e1e3e8"),
        Dark = new("#111318", "#1a1d24", "#e9eaee", "#a7acb8", "#9aa6ff", "#111318", "#5eead4", "#2c303a"),
        Radius = "soft",
        Header = "inline",
        Hero = "split",
        Cards = "bordered",
        Buttons = "pill",
        Density = "comfortable",
    };

    private static readonly Dictionary<string, string[]> Options = new()
    {
        ["mode"] = ["light", "dark", "auto"],
        ["radius"] = ["none", "subtle", "soft", "round"],
        ["header"] = ["inline", "centered", "masthead", "minimal"],
        ["hero"] = ["split", "full-bleed", "editorial", "statement"],
        ["cards"] = ["flat", "bordered", "elevated", "overlay"],
        ["buttons"] = ["square", "rounded", "pill", "outline"],
        ["density"] = ["compact", "comfortable", "spacious"],
    };

    private const string Sans = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    private const string Serif = "ui-serif, Georgia, 'Times New Roman', serif";
    private const string Condensed = "Impact, 'Arial Narrow', 'Helvetica Neue', sans-serif";
    private const string Mono = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

    /// <summary>Each family: its CSS name, the weights shipped (of 400/600/700) and a look-alike fallback stack.</summary>
    public static readonly IReadOnlyDictionary<string, (string Family, int[] Weights, string Fallback)> FontInfo =
        new Dictionary<string, (string, int[], string)>
        {
            ["inter"] = ("Inter", [400, 600, 700], Sans),
            ["dm-sans"] = ("DM Sans", [400, 600, 700], Sans),
            ["ibm-plex-sans"] = ("IBM Plex Sans", [400, 600, 700], Sans),
            ["space-grotesk"] = ("Space Grotesk", [400, 600, 700], Sans),
            ["sora"] = ("Sora", [400, 600, 700], Sans),
            ["archivo"] = ("Archivo", [400, 600, 700], Sans),
            ["syne"] = ("Syne", [400, 600, 700], Sans),
            ["fraunces"] = ("Fraunces", [400, 600, 700], Serif),
            ["playfair-display"] = ("Playfair Display", [400, 600, 700], Serif),
            ["source-serif-4"] = ("Source Serif 4", [400, 600, 700], Serif),
            ["cormorant-garamond"] = ("Cormorant Garamond", [400, 600, 700], Serif),
            ["dm-serif-display"] = ("DM Serif Display", [400], Serif),
            ["bebas-neue"] = ("Bebas Neue", [400], Condensed),
            ["anton"] = ("Anton", [400], Condensed),
            ["oswald"] = ("Oswald", [400, 600, 700], Condensed),
            ["jetbrains-mono"] = ("JetBrains Mono", [400, 600, 700], Mono),
        };

    /// <summary>The file name <c>@fontsource/&lt;font&gt;</c> ships for a latin weight (and the name it is served under).</summary>
    public static string FontFile(string font, int weight) => $"{font}-latin-{weight}-normal.woff2";

    /// <summary>Every file a site may need: what <c>scripts/vendor-fonts.mjs</c> copies into <c>wwwroot/fonts</c>.</summary>
    public static readonly IReadOnlyList<string> FontFiles = Fonts.SelectMany(f => FontInfo[f].Weights.Select(w => FontFile(f, w))).ToList();

    // -----------------------------------------------------------------------------------------------------------
    // Colour maths (the same as the Admin UI's theme editor and theme.ts)

    public const double AaText = 4.5;

    private static bool IsHex(string? v) =>
        v is { Length: 7 } && v[0] == '#' && v.Skip(1).All(Uri.IsHexDigit);

    private static (double R, double G, double B) HexToRgb(string hex)
    {
        var n = int.Parse(hex.AsSpan(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        return ((n >> 16) & 255, (n >> 8) & 255, n & 255);
    }

    // JavaScript's Math.round (halves round up), so results match theme.ts exactly.
    private static int JsRound(double v) => (int)Math.Floor(v + 0.5);

    private static string RgbToHex(double r, double g, double b)
    {
        static string Part(double v) => JsRound(Math.Min(255, Math.Max(0, v))).ToString("x2", CultureInfo.InvariantCulture);
        return "#" + Part(r) + Part(g) + Part(b);
    }

    private static double Luminance(string hex)
    {
        static double Channel(double v)
        {
            var c = v / 255;
            return c <= 0.03928 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
        }
        var (r, g, b) = HexToRgb(hex);
        return 0.2126 * Channel(r) + 0.7152 * Channel(g) + 0.0722 * Channel(b);
    }

    /// <summary>WCAG contrast ratio, 1 … 21.</summary>
    public static double ContrastRatio(string a, string b)
    {
        var la = Luminance(a);
        var lb = Luminance(b);
        return (Math.Max(la, lb) + 0.05) / (Math.Min(la, lb) + 0.05);
    }

    /// <summary><paramref name="a"/> moved <paramref name="t"/> (0 … 1) of the way to <paramref name="b"/>, in sRGB.</summary>
    public static string MixColors(string a, string b, double t)
    {
        var ca = HexToRgb(a);
        var cb = HexToRgb(b);
        return RgbToHex(ca.R + (cb.R - ca.R) * t, ca.G + (cb.G - ca.G) * t, ca.B + (cb.B - ca.B) * t);
    }

    private static (double H, double S, double L) HexToHsl(string hex)
    {
        var (r0, g0, b0) = HexToRgb(hex);
        double r = r0 / 255, g = g0 / 255, b = b0 / 255;
        var max = Math.Max(r, Math.Max(g, b));
        var min = Math.Min(r, Math.Min(g, b));
        var l = (max + min) / 2;
        if (max == min) return (0, 0, l);
        var d = max - min;
        var s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        var h = max == r ? (g - b) / d + (g < b ? 6 : 0) : max == g ? (b - r) / d + 2 : (r - g) / d + 4;
        return (h * 60, s, l);
    }

    private static string HslToHex(double h, double s, double l)
    {
        var c = (1 - Math.Abs(2 * l - 1)) * s;
        var hp = (((h % 360) + 360) % 360) / 60;
        var x = c * (1 - Math.Abs((hp % 2) - 1));
        var (r1, g1, b1) = hp < 1 ? (c, x, 0.0) : hp < 2 ? (x, c, 0.0) : hp < 3 ? (0.0, c, x) : hp < 4 ? (0.0, x, c) : hp < 5 ? (x, 0.0, c) : (c, 0.0, x);
        var m = l - c / 2;
        return RgbToHex((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
    }

    /// <summary>
    /// <paramref name="color"/> with its lightness (hue and saturation kept) moved the shortest distance, darker or
    /// lighter, until it has <paramref name="min"/> contrast against <paramref name="against"/>; black or white when no
    /// lightness gets there.
    /// </summary>
    public static string NudgeForContrast(string color, string against, double min = AaText)
    {
        if (ContrastRatio(color, against) >= min) return color;
        var (h, s, l) = HexToHsl(color);
        const double step = 0.005;
        for (var delta = step; delta <= 1 + step; delta += step)
        {
            foreach (var next in new[] { l - delta, l + delta })
            {
                if (next < 0 || next > 1) continue;
                var candidate = HslToHex(h, s, next);
                if (ContrastRatio(candidate, against) >= min) return candidate;
            }
        }
        return ContrastRatio("#000000", against) >= ContrastRatio("#ffffff", against) ? "#000000" : "#ffffff";
    }

    /// <summary>The pairs spec 060 guards, in order; <c>Adjust</c> is the colour that moves.</summary>
    private static readonly (string Fg, string Bg, string Adjust)[] ContrastPairs =
    [
        ("text", "background", "text"),
        ("text", "surface", "text"),
        // The brand colour moves rather than the button label, so the label stays white or black
        ("on_primary", "primary", "primary"),
        ("muted", "background", "muted"),
    ];

    private static string Label(string key) => key.Replace('_', ' ');

    private static ThemePalette GuardPalette(ThemePalette palette, string scheme, List<string> warnings)
    {
        var p = palette;
        foreach (var (fg, bg, adjust) in ContrastPairs)
        {
            var ratio = ContrastRatio(p.Get(fg), p.Get(bg));
            if (ratio >= AaText) continue;
            var other = adjust == fg ? bg : fg;
            var before = p.Get(adjust);
            p = p.With(adjust, NudgeForContrast(before, p.Get(other)));
            var shown = (Math.Floor(ratio * 100) / 100).ToString("F2", CultureInfo.InvariantCulture);
            warnings.Add($"{scheme}: {Label(fg)} on {Label(bg)} is {shown}:1 (below {AaText.ToString(CultureInfo.InvariantCulture)}:1); {Label(adjust)} {before} adjusted to {p.Get(adjust)}");
        }
        return p;
    }

    // -----------------------------------------------------------------------------------------------------------
    // Resolving the setting

    private static string Display(JsonNode? value) => value switch
    {
        JsonValue v when v.TryGetValue(out string? s) => s,
        JsonValue v when v.TryGetValue(out bool b) => b ? "true" : "false",
        JsonValue v => v.ToJsonString(),
        JsonArray a => string.Join(",", a.Select(Display)),
        JsonObject => "[object Object]",
        _ => "null",
    };

    private static string? AsString(JsonNode? value) => value is JsonValue v && v.TryGetValue(out string? s) ? s : null;

    private static string Pick(JsonObject input, string key, string fallback, List<string> warnings)
    {
        var value = input[key];
        if (value is null) return fallback;
        if (AsString(value) is { } s && Options[key].Contains(s)) return s;
        warnings.Add($"{key}: \"{Display(value)}\" is not one of {string.Join(", ", Options[key])}; using {fallback}");
        return fallback;
    }

    private static ThemePalette Palette(JsonNode? input, ThemePalette defaults, string scheme, List<string> warnings)
    {
        var p = defaults;
        if (input is JsonObject o)
        {
            foreach (var key in ThemePalette.Keys)
            {
                var value = o[key];
                if (value is null) continue;
                if (AsString(value) is { } s && IsHex(s)) p = p.With(key, s.ToLowerInvariant());
                else warnings.Add($"{scheme}.{key}: \"{Display(value)}\" is not a #RRGGBB colour; ignored");
            }
        }
        return GuardPalette(p, scheme, warnings);
    }

    private static string? Font(JsonNode? value, string role, List<string> warnings)
    {
        if (value is null || AsString(value) == "") return null;
        if (AsString(value) is { } s && Fonts.Contains(s)) return s;
        warnings.Add($"fonts.{role}: \"{Display(value)}\" is not a bundled font; using the starter's default");
        return null;
    }

    /// <summary>The site's theme, validated and complete; <c>null</c> when the site has none.</summary>
    public static ResolvedTheme? Resolve(JsonNode? input)
    {
        if (input is not JsonObject t) return null;
        var warnings = new List<string>();
        var fonts = t["fonts"] as JsonObject ?? [];
        var d = Default;
        // Same order as theme.ts, so the warnings come out in the same order
        var mode = Pick(t, "mode", d.Mode, warnings);
        var light = Palette(t["colors"], d.Light, "colors", warnings);
        var dark = Palette(t["dark"], d.Dark, "dark", warnings);
        var heading = Font(fonts["heading"], "heading", warnings);
        var body = Font(fonts["body"], "body", warnings);
        return new ResolvedTheme
        {
            Mode = mode,
            Light = light,
            Dark = dark,
            HeadingFont = heading,
            BodyFont = body,
            Radius = Pick(t, "radius", d.Radius, warnings),
            Header = Pick(t, "header", d.Header, warnings),
            Hero = Pick(t, "hero", d.Hero, warnings),
            Cards = Pick(t, "cards", d.Cards, warnings),
            Buttons = Pick(t, "buttons", d.Buttons, warnings),
            Density = Pick(t, "density", d.Density, warnings),
            Warnings = warnings,
        };
    }

    private static readonly ConcurrentDictionary<string, bool> Warned = new();

    /// <summary>Log the theme's adjustments once each, in development only (production stays quiet).</summary>
    public static void WarnInDevelopment(ResolvedTheme? theme, bool development, ILogger log)
    {
        if (theme is null || !development) return;
        foreach (var w in theme.Warnings)
            if (Warned.TryAdd(w, true)) log.LogWarning("[loomwork] site theme: {Warning}", w);
    }

    // -----------------------------------------------------------------------------------------------------------
    // Output

    /// <summary>The custom properties for one colour scheme: the palette plus derived tokens.</summary>
    public static IReadOnlyList<KeyValuePair<string, string>> Tokens(ThemePalette p)
    {
        var hover = NudgeForContrast(MixColors(p.Primary, p.Text, 0.16), p.OnPrimary);
        var onAccent = ContrastRatio("#ffffff", p.Accent) >= ContrastRatio("#000000", p.Accent) ? "#ffffff" : "#000000";
        return
        [
            new("--lw-bg", p.Background),
            new("--lw-surface", p.Surface),
            new("--lw-surface-2", MixColors(p.Surface, p.Text, 0.05)),
            new("--lw-text", p.Text),
            new("--lw-muted", p.Muted),
            new("--lw-primary", p.Primary),
            new("--lw-on-primary", p.OnPrimary),
            new("--lw-primary-hover", hover),
            new("--lw-primary-soft", MixColors(p.Background, p.Primary, 0.12)),
            // Links sit on the page and on surfaces (an inline header, cards): readable on both
            new("--lw-link", NudgeForContrast(NudgeForContrast(p.Primary, p.Background), p.Surface)),
            new("--lw-accent", p.Accent),
            new("--lw-on-accent", onAccent),
            new("--lw-border", p.Border),
            new("--lw-focus", NudgeForContrast(p.Primary, p.Background, 3)),
            new("--lw-danger", NudgeForContrast("#b3261e", p.Background)),
            .. BannerTokens(p),
        ];
    }

    /// <summary>Notification banner hues (spec 061); <c>info</c> uses the theme's primary colour.</summary>
    private static readonly Dictionary<string, string> BannerHues = new() { ["success"] = "#1f7a3a", ["warning"] = "#b45309", ["critical"] = "#b3261e" };

    /// <summary>
    /// Banner colours for one scheme (spec 061, <c>bannerTokens</c> in theme.ts): a tinted background with the text nudged
    /// to AA (4.5:1) on it and an accent (icon, rule) at 3:1; <c>critical</c> is solid, its text white or black, whichever
    /// reads, at AA.
    /// </summary>
    public static IReadOnlyList<KeyValuePair<string, string>> BannerTokens(ThemePalette p)
    {
        var output = new List<KeyValuePair<string, string>>();
        foreach (var tone in new[] { "info", "success", "warning", "critical" })
        {
            var hue = tone == "info" ? p.Primary : BannerHues[tone];
            string bg, fg, accent;
            if (tone == "critical")
            {
                var solid = NudgeForContrast(hue, p.Background, 3);
                fg = ContrastRatio("#ffffff", solid) >= ContrastRatio("#000000", solid) ? "#ffffff" : "#000000";
                bg = NudgeForContrast(solid, fg);
                accent = fg;
            }
            else
            {
                bg = MixColors(p.Background, hue, tone == "warning" ? 0.16 : 0.14);
                fg = NudgeForContrast(p.Text, bg);
                accent = NudgeForContrast(hue, bg, 3);
            }
            output.Add(new($"--lw-banner-{tone}-bg", bg));
            output.Add(new($"--lw-banner-{tone}-fg", fg));
            output.Add(new($"--lw-banner-{tone}-accent", accent));
        }
        return output;
    }

    private static readonly Dictionary<string, int[]> RadiusScale = new()
    {
        ["none"] = [0, 0, 0], ["subtle"] = [3, 6, 8], ["soft"] = [8, 14, 20], ["round"] = [12, 22, 32],
    };
    private static readonly Dictionary<string, double> DensityScale = new() { ["compact"] = 0.8, ["comfortable"] = 1, ["spacious"] = 1.3 };
    private static readonly string[] CondensedFonts = ["bebas-neue", "anton", "oswald"];

    private static string ButtonRadius(string buttons, int[] r) => buttons switch
    {
        "square" => "0px",
        "rounded" => $"{Math.Max(6, r[0])}px",
        "pill" => "999px",
        _ => $"{r[0]}px", // outline
    };

    private static string Stack(string font) => $"'{FontInfo[font].Family}', {FontInfo[font].Fallback}";

    private static string Num(double v) => v.ToString("R", CultureInfo.InvariantCulture);

    /// <summary>
    /// Scheme-independent properties: radius and spacing scales, font stacks and heading weight, and the dark palette
    /// under the names the always-dark sections use (full-bleed heroes, overlay cards): ink, paper and glow.
    /// </summary>
    public static IReadOnlyList<KeyValuePair<string, string>> Scale(ResolvedTheme t)
    {
        var r = RadiusScale[t.Radius];
        var d = t.Dark;
        var density = DensityScale[t.Density];
        var singleWeight = t.HeadingFont is { } hf && FontInfo[hf].Weights.Length == 1;
        var condensed = t.HeadingFont is { } cf && CondensedFonts.Contains(cf);
        var out_ = new List<KeyValuePair<string, string>>
        {
            new("--lw-radius-sm", $"{r[0]}px"),
            new("--lw-radius", $"{r[1]}px"),
            new("--lw-radius-lg", $"{r[2]}px"),
            new("--lw-radius-button", ButtonRadius(t.Buttons, r)),
            new("--lw-density", Num(density)),
            new("--lw-space", $"{Num(density)}rem"),
            new("--lw-heading-weight", singleWeight ? "400" : "700"),
            new("--lw-heading-tracking", condensed ? "0.02em" : "-0.01em"),
            new("--lw-ink", d.Background),
            new("--lw-ink-2", d.Surface),
            new("--lw-ink-border", d.Border),
            new("--lw-paper", d.Text),
            new("--lw-paper-muted", d.Muted),
            new("--lw-glow", d.Primary),
            new("--lw-on-glow", d.OnPrimary),
            new("--lw-glow-link", NudgeForContrast(d.Primary, d.Background)),
        };
        if (t.HeadingFont is { } h) out_.Add(new("--lw-font-heading", Stack(h)));
        if (t.BodyFont is { } b) out_.Add(new("--lw-font-body", Stack(b)));
        return out_;
    }

    /// <summary>Attributes for <c>&lt;html&gt;</c>: <c>data-lw-theme</c> turns the mapping on; the rest pick the variants.</summary>
    public static IReadOnlyList<KeyValuePair<string, string>> Attributes(ResolvedTheme? t) => t is null
        ? []
        :
        [
            new("data-lw-theme", ""),
            new("data-theme-mode", t.Mode),
            new("data-theme-header", t.Header),
            new("data-theme-hero", t.Hero),
            new("data-theme-cards", t.Cards),
            new("data-theme-buttons", t.Buttons),
            new("data-theme-radius", t.Radius),
            new("data-theme-density", t.Density),
        ];

    private static IEnumerable<string> Families(ResolvedTheme t) =>
        new[] { t.HeadingFont, t.BodyFont }.OfType<string>().Distinct();

    /// <summary>The <c>@font-face</c> rules the page needs: only the families in use.</summary>
    public static IReadOnlyList<ThemeFontFace> FontFaces(ResolvedTheme? t, string fontBase = "/fonts") => t is null
        ? []
        : Families(t).SelectMany(font => FontInfo[font].Weights.Select(w => new ThemeFontFace(font, FontInfo[font].Family, w, $"{fontBase}/{FontFile(font, w)}"))).ToList();

    /// <summary>Files to preload: the heading's display weight and the body's regular.</summary>
    public static IReadOnlyList<string> Preloads(ResolvedTheme? t, string fontBase = "/fonts")
    {
        if (t is null) return [];
        var out_ = new List<string>();
        if (t.HeadingFont is { } h) out_.Add($"{fontBase}/{FontFile(h, FontInfo[h].Weights.Max())}");
        if (t.BodyFont is { } b) out_.Add($"{fontBase}/{FontFile(b, 400)}");
        return out_.Distinct().ToList();
    }

    private static string Block(string selector, IEnumerable<KeyValuePair<string, string>> props) =>
        selector + "{" + string.Join(";", props.Select(p => $"{p.Key}:{p.Value}")) + "}";

    /// <summary>The theme stylesheet (no <c>&lt;</c> or user text: every value was validated). Empty without a theme.</summary>
    public static string Css(ResolvedTheme? t, string fontBase = "/fonts", string schemeAttribute = "data-scheme")
    {
        if (t is null) return "";
        var attr = schemeAttribute;
        var faces = FontFaces(t, fontBase).Select(f =>
            $"@font-face{{font-family:'{f.Family}';font-style:normal;font-weight:{f.Weight};font-display:swap;src:url({f.Url}) format(\"woff2\")}}");
        var light = Tokens(t.Light).Append(new("color-scheme", "light")).ToList();
        var dark = Tokens(t.Dark).Append(new("color-scheme", "dark")).ToList();
        var scale = Scale(t);
        var rules = new List<string>();
        if (t.Mode == "dark")
        {
            rules.Add(Block("html:root", scale.Concat(dark)));
            rules.Add(Block($"html:root[{attr}=\"light\"]", light));
        }
        else
        {
            rules.Add(Block("html:root", scale.Concat(light)));
            if (t.Mode == "auto") rules.Add($"@media (prefers-color-scheme: dark){{{Block($"html:root:not([{attr}=\"light\"])", dark)}}}");
            rules.Add(Block($"html:root[{attr}=\"dark\"]", dark));
        }
        return string.Join("\n", faces.Concat(rules));
    }

    /// <summary><c>&lt;meta name="theme-color"&gt;</c> entries (and the manifest's colours): the page background for each scheme shown.</summary>
    public static IReadOnlyList<ThemeColor> Colors(ResolvedTheme? t) => t switch
    {
        null => [],
        { Mode: "light" } => [new(null, t.Light.Background)],
        { Mode: "dark" } => [new(null, t.Dark.Background)],
        _ => [new("(prefers-color-scheme: light)", t.Light.Background), new("(prefers-color-scheme: dark)", t.Dark.Background)],
    };

    /// <summary>The <c>color-scheme</c> meta value: the theme's mode, or both when it follows the device.</summary>
    public static string ColorScheme(ResolvedTheme? t) => t is null || t.Mode == "auto" ? "light dark" : t.Mode;

    /// <summary>A web app manifest whose colours follow the theme (the default scheme's background).</summary>
    public static JsonObject Manifest(ResolvedTheme? t, string name, string? shortName = null, string? icon = null)
    {
        var p = t is null ? Default.Light : t.Mode == "dark" ? t.Dark : t.Light;
        var icons = new JsonArray();
        if (!string.IsNullOrEmpty(icon)) icons.Add(new JsonObject { ["src"] = icon, ["sizes"] = "any" });
        return new JsonObject
        {
            ["name"] = name,
            ["short_name"] = shortName ?? name,
            ["start_url"] = "/",
            ["display"] = "browser",
            ["background_color"] = p.Background,
            ["theme_color"] = p.Background,
            ["icons"] = icons,
        };
    }

    /// <summary>A short, stable hash of the stylesheet, for its ETag and the cache-busting <c>?v=</c> in the page.</summary>
    public static string Version(string css) =>
        Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(css)))[..16].ToLowerInvariant();
}
