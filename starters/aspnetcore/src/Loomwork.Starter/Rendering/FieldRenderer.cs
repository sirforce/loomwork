using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Rendering;

/// <summary>
/// Renders any field by its schema type: short_text, long_text, wysiwyg, number, date, dropdown, boolean, media,
/// reference, repeater, component and component_picker. Used for page types and collections the starter has no
/// dedicated template for.
/// </summary>
public static partial class FieldRenderer
{
    private static readonly HashSet<string> Scalar = ["short_text", "number", "date", "dropdown", "boolean"];

    /// <summary>Keys that configure how a section looks (a grid's columns, a layout, a frame), not content to show.</summary>
    public static readonly string[] SettingKeys =
        ["columns", "layout", "variant", "style", "align", "alignment", "theme", "frame", "image_position", "background", "size", "limit", "zoom"];

    /// <summary>A presentation setting: a scalar value under a setting key, or a <c>show_*</c> switch. Never rendered as a fact.</summary>
    public static bool IsSetting(string key, JsonNode? value)
    {
        if (value is not JsonValue v) return false;
        var kind = v.GetValueKind();
        if (key.StartsWith("show_", StringComparison.Ordinal)) return kind is JsonValueKind.True or JsonValueKind.False;
        return SettingKeys.Contains(key) && kind is JsonValueKind.String or JsonValueKind.Number;
    }

    /// <summary>A section's settings as <c>data-*</c> attributes (<c> data-columns="3" data-layout="grid"</c>).</summary>
    public static string SettingAttributes(JsonObject fields)
    {
        var sb = new StringBuilder();
        foreach (var key in SettingKeys)
        {
            var value = fields[key];
            if (!IsSetting(key, value)) continue;
            var clean = Html.Slugify(value!.ToString());
            if (clean.Length > 0) sb.Append($" data-{key.Replace('_', '-')}=\"{Html.E(clean)}\"");
        }
        return sb.ToString();
    }

    /// <summary>
    /// Renders fields in schema order. Consecutive short values become one definition list ("facts");
    /// longer values get a heading each. Keys in <paramref name="skip"/> (already shown elsewhere) are left out.
    /// </summary>
    public static void Fields(StringBuilder sb, JsonObject fields, IReadOnlyList<FieldDef> defs, RenderContext ctx,
        ContentTypeDef? owner = null, ISet<string>? skip = null, int headingLevel = 2, bool labelReferences = true,
        (string MediaKey, string Text)? caption = null, bool row = false)
    {
        var facts = new List<(string Label, string Html)>();
        var plan = Plan(fields, defs);
        // In a repeater row (a step, a stage) the short facts are one compact line after the row's text
        void Flush()
        {
            if (facts.Count == 0) return;
            sb.Append(row ? "<dl class=\"facts facts--inline\">" : "<dl class=\"facts\">");
            foreach (var (d, h) in facts)
                sb.Append($"<div><dt>{Html.E(d)}</dt><dd>{h}</dd></div>");
            sb.Append("</dl>");
            facts.Clear();
        }

        // In a section, a repeater that is the section's only content needs no label: the section heading names it
        var blocks = defs.Where((d) => skip?.Contains(d.Key) != true && !plan.Hidden.Contains(d.Key) && !Consumed(d, fields, defs) && !IsEmpty(fields[d.Key])
            && !IsSetting(d.Key, fields[d.Key]) && !(Scalar.Contains(d.Type) && !(d.Type == "short_text" && d.Multiple))).ToList();
        var soleRepeater = !labelReferences && blocks.Count == 1 && blocks[0].Type == "repeater" ? blocks[0].Key : null;

        foreach (var def in defs)
        {
            if (skip?.Contains(def.Key) == true || plan.Hidden.Contains(def.Key) || Consumed(def, fields, defs)) continue;
            var value = fields[def.Key];
            if (IsEmpty(value) || IsSetting(def.Key, value)) continue;

            // "Salary minimum" and "Salary maximum" are one fact: "$118,000 to $138,000 a year"
            if (plan.Ranges.TryGetValue(def.Key, out var range))
            {
                facts.Add((range.Label, range.Html(ctx)));
                continue;
            }

            // A row's main text is its body, not a labelled field
            if (row && RowTextKeys.Contains(def.Key) && def.Type is "long_text" or "wysiwyg" or "short_text")
            {
                sb.Append(Value(def, value, fields, ctx, owner, headingLevel + 1));
                continue;
            }

            if (PairedLink(def, fields) is { } link)
            {
                Flush();
                sb.Append($"<p><a class=\"button button--secondary\" href=\"{Html.Url(ctx.ActionHref(link.Label, link.Url))}\">{Html.E(link.Label)}</a></p>");
                continue;
            }

            if (Scalar.Contains(def.Type) && !(def.Type == "short_text" && def.Multiple))
            {
                var html = Value(def, value, fields, ctx, owner);
                if (html.Length > 0) facts.Add((plan.Labels.GetValueOrDefault(def.Key) ?? FactLabel(def, value), html));
                continue;
            }

            Flush();
            var block = Value(def, value, fields, ctx, owner, headingLevel + 1);
            if (block.Length == 0) continue;
            if (caption is not null && def.Key == caption.Value.MediaKey)
                block = def.Multiple
                    ? $"<figure class=\"field__figure\">{block}<figcaption>{Html.E(caption.Value.Text)}</figcaption></figure>"
                    : block.Replace("</figure>", $"<figcaption>{Html.E(caption.Value.Text)}</figcaption></figure>");
            // In a section, references and logo rows speak for themselves under the section heading
            var unlabelled = !labelReferences && (def.Type == "reference" || (def.Type == "media" && def.Key.Contains("logo", StringComparison.OrdinalIgnoreCase)));
            // One image needs no heading: its alt text says what it shows
            var loneImage = def.Type == "media" && ItemSummary.FirstUrl(value) is { } only && Html.IsImageUrl(only) && value is not JsonArray { Count: > 1 };
            if (def.Type == "component_picker" || unlabelled || loneImage || def.Key == soleRepeater) { sb.Append(block); continue; }
            sb.Append($"<div class=\"field field--{Html.E(def.Type)}\" data-field=\"{Html.E(def.Key)}\">");
            sb.Append($"<h{headingLevel} class=\"field__label\">{Html.E(Html.Label(def.Name))}</h{headingLevel}>");
            sb.Append(block).Append("</div>");
        }
        Flush();
    }

    /// <summary>What <see cref="Fields"/> shows differently from "one field, one fact": see <see cref="Plan"/>.</summary>
    private sealed record FieldPlan(HashSet<string> Hidden, Dictionary<string, RangeFact> Ranges, Dictionary<string, string> Labels);

    /// <summary>A minimum and a maximum shown as one fact, with their currency and unit ("a year").</summary>
    private sealed record RangeFact(string Label, string Key, double Min, double Max, string? Currency, string? Per)
    {
        public string Html(RenderContext ctx)
        {
            string One(double d) => Currency is null ? Number(JsonValue.Create(d), ctx, Key) : Rendering.Html.E(Money(d, Currency, ctx));
            var text = Min == Max ? One(Min) : $"{One(Min)} to {One(Max)}";
            return Per is null ? text : $"{text} {Rendering.Html.E(Per)}";
        }
    }

    /// <summary>
    /// Reads the fields as a person would: <c>x_min</c> and <c>x_max</c> are one range (with <c>x_unit</c> and the
    /// currency); a written <c>x_label</c> ("5 to 7 weeks") replaces the number it describes (<c>typical_x_weeks</c>); the
    /// currency of a price is part of the price; and a form's settings (a placeholder, a button label) are not facts.
    /// </summary>
    private static FieldPlan Plan(JsonObject fields, IReadOnlyList<FieldDef> defs)
    {
        var plan = new FieldPlan([], [], []);
        bool Has(string key) => !IsEmpty(fields[key]);
        double? Num(string key) => fields[key] is JsonValue v && v.GetValueKind() == JsonValueKind.Number && v.TryGetValue(out double d) ? d : null;
        var currency = Html.Str(fields, "currency") is { Length: 3 } c && c.All(char.IsLetter) ? c.ToUpperInvariant() : null;
        var money = false;

        foreach (var def in defs)
        {
            var k = def.Key;
            if (def.Type == "number" && k.EndsWith("_min", StringComparison.Ordinal) && Num(k) is { } min && Num(k[..^4] + "_max") is { } max)
            {
                var stem = k[..^4];
                var isMoney = MoneyKey().IsMatch(stem);
                var unit = Html.Str(fields, stem + "_unit");
                plan.Ranges[k] = new RangeFact(Html.Humanize(stem), k, min, max, isMoney ? currency ?? CurrencyIn(def.Name) ?? "USD" : null, Per(unit));
                plan.Hidden.Add(stem + "_max");
                if (unit is not null) plan.Hidden.Add(stem + "_unit");
                money |= isMoney;
            }
            else if (def.Type == "number" && Has(k) && (def.Format == "money" || MoneyKey().IsMatch(k))) money = true;

            if (def.Type == "short_text" && !def.Multiple && k.EndsWith("_label", StringComparison.Ordinal) && Has(k) && fields[k[..^6] + "_url"] is null)
            {
                var stem = k[..^6];
                var twin = defs.FirstOrDefault(d => d.Type == "number" && Has(d.Key) && UnitSuffix().Replace(d.Key, "") is var bare
                    && (bare == stem || bare.EndsWith("_" + stem, StringComparison.Ordinal)));
                if (twin is not null)
                {
                    plan.Hidden.Add(twin.Key);
                    plan.Labels[k] = FactLabel(twin, fields[twin.Key]);
                }
            }

            if (FormSettingKey().IsMatch(k) || (k is "button_label" or "submit_label" && fields[k[..^6] + "_url"] is null && defs.Any(d => FormSettingKey().IsMatch(d.Key))))
                plan.Hidden.Add(k);
        }
        if (money && currency is not null) plan.Hidden.Add("currency");
        return plan;
    }

    /// <summary>"YEAR" → "a year", "HOUR" → "an hour"; null for anything that isn't a period.</summary>
    private static string? Per(string? unit) => unit?.Trim().ToLowerInvariant() switch
    {
        "hour" or "hourly" => "an hour",
        "day" or "daily" => "a day",
        "week" or "weekly" => "a week",
        "month" or "monthly" => "a month",
        "year" or "yearly" or "annual" or "annually" => "a year",
        _ => null,
    };

    /// <summary>A currency code an editor's note names: "Starting price (USD)" → "USD".</summary>
    private static string? CurrencyIn(string name) => CurrencyNote().Match(name) is { Success: true } m ? m.Groups[1].Value : null;

    /// <summary>
    /// The label of a fact: the field's name without editor notes ("Joined (year)" → "Joined"), without the unit the
    /// value now carries ("Prep minutes" → "Prep") and, for a link, without "URL" ("Project URL" → "Project").
    /// </summary>
    private static string FactLabel(FieldDef def, JsonNode? value)
    {
        var label = Html.Label(def.Name);
        if (def.Type == "number" && UnitSuffix().Match(def.Key) is { Success: true } unit
            && label.EndsWith(" " + unit.Groups[1].Value, StringComparison.OrdinalIgnoreCase) && label.Length > unit.Groups[1].Length + 1)
            label = label[..^(unit.Groups[1].Length + 1)];
        if (def.Type == "short_text" && label.EndsWith(" URL", StringComparison.OrdinalIgnoreCase) && Html.Str(value) is { } s
            && (s.StartsWith("http://") || s.StartsWith("https://")))
            label = label[..^4];
        return label;
    }

    [GeneratedRegex(@"(^|_)(price|prices|salary|fee|fees|cost|costs)(_|$)", RegexOptions.IgnoreCase)] private static partial Regex MoneyKey();
    [GeneratedRegex(@"(^|_)(year|since|founded|established|joined|opened|vintage)(_|$)", RegexOptions.IgnoreCase)] private static partial Regex YearKey();
    [GeneratedRegex(@"_(days|nights|hours|minutes|weeks|months|years|km|miles|kg|people|guests)$")] private static partial Regex UnitSuffix();
    [GeneratedRegex(@"\(([A-Z]{3})\)")] private static partial Regex CurrencyNote();
    [GeneratedRegex(@"\((g|grams|kg|ml|l|m|cm|mm|km|°C|°F|seconds|minutes|hours|days|weeks|months|years)\)\s*$")] private static partial Regex UnitNote();
    [GeneratedRegex(@"(^|_)placeholder$")] private static partial Regex FormSettingKey();

    /// <summary>Keys holding a repeater row's main text, shown as its body without a label.</summary>
    private static readonly HashSet<string> RowTextKeys = ["text", "body", "description", "summary", "details", "content"];

    /// <summary>The HTML for one value, without a label.</summary>
    public static string Value(FieldDef def, JsonNode? value, JsonObject? siblings, RenderContext ctx,
        ContentTypeDef? owner = null, int headingLevel = 3)
    {
        if (IsEmpty(value)) return "";
        if (def.Multiple && value is JsonArray arr && def.Type is not ("media" or "reference" or "repeater" or "component_picker"))
        {
            var single = def with { Multiple = false };
            var parts = arr.Select(v => Value(single, v, siblings, ctx, owner, headingLevel)).Where(p => p.Length > 0).ToList();
            if (parts.Count == 0) return "";
            return def.Type == "short_text" && parts.All(p => p.Length < 80)
                ? "<ul class=\"chips\">" + string.Concat(parts.Select(p => $"<li>{p}</li>")) + "</ul>"
                : "<ul>" + string.Concat(parts.Select(p => $"<li>{p}</li>")) + "</ul>";
        }

        switch (def.Type)
        {
            case "short_text":
            {
                var s = Html.Str(value) ?? "";
                // A bare address: shown without its scheme; on demos a made-up host leads to /demo
                if (s.StartsWith("http://") || s.StartsWith("https://")) return $"<a href=\"{Html.Url(ctx.OutboundHref(s))}\">{Html.E(Html.LinkText(s))}</a>";
                if (def.Key.Contains("email") && s.Contains('@')) return $"<a href=\"mailto:{Html.E(s)}\">{Html.E(s)}</a>";
                if (def.Key.Contains("phone")) return $"<a href=\"tel:{Html.E(s.Replace(" ", ""))}\">{Html.E(s)}</a>";
                return Html.E(s);
            }
            case "long_text":
                return Paragraphs(Html.Str(value));
            case "wysiwyg":
                return $"<div class=\"prose\">{SafeHtml.Rich(Html.Str(value))}</div>";
            case "number":
                return NumberFact(def, value, siblings, ctx);
            case "date":
                return Date(Html.Str(value), ctx);
            case "dropdown":
                return $"<span class=\"badge\">{Html.E(Html.Choice(Html.Str(value), def.Options))}</span>";
            case "boolean":
                return value is JsonValue b && b.GetValueKind() == JsonValueKind.True ? ctx.T("yes") : ctx.T("no");
            case "media":
                return Media(def, value, siblings, ctx);
            case "reference":
                return References(value, ctx);
            case "repeater":
                return Repeater(def, value, ctx, owner, headingLevel);
            case "component":
            {
                if (value is not JsonObject obj) return "";
                var defs = def.Fields ?? owner?.Component(def.Key)?.Fields ?? FieldInference.Infer(obj);
                var sb = new StringBuilder("<div class=\"component\">");
                Fields(sb, obj, defs, ctx, owner, null, headingLevel);
                return sb.Append("</div>").ToString();
            }
            case "component_picker":
            {
                if (value is not JsonArray sections) return "";
                var sb = new StringBuilder();
                foreach (var s in sections.OfType<JsonObject>()) SectionRenderer.Render(sb, s, owner, ctx);
                return sb.ToString();
            }
            default:
                return Html.E(Html.Str(value));
        }
    }

    public static string Paragraphs(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        var paras = text.Replace("\r\n", "\n").Split("\n\n", StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        return string.Concat(paras.Select(p => $"<p>{Html.E(p).Replace("\n", "<br>")}</p>"));
    }

    /// <summary>
    /// A number as a person writes it: grouped ("118,000"), except a year ("2025": a whole number from 1000 to 2999
    /// under a key that names a year, such as <c>year</c>, <c>joined_year</c> or <c>founded</c>).
    /// </summary>
    public static string Number(JsonNode? value, RenderContext ctx, string? key = null)
    {
        if (value is JsonValue v && v.TryGetValue(out double d))
        {
            if (key is not null && d % 1 == 0 && d is >= 1000 and <= 2999 && YearKey().IsMatch(key))
                return ((int)d).ToString(CultureInfo.InvariantCulture);
            return Html.E(d % 1 == 0 ? d.ToString("#,0", ctx.Culture) : d.ToString("#,0.##", ctx.Culture));
        }
        return Html.E(Html.Str(value));
    }

    /// <summary>A number field: money under a price key ("$18,000"), with its unit under a unit key ("6 weeks"), else <see cref="Number"/>.</summary>
    private static string NumberFact(FieldDef def, JsonNode? value, JsonObject? siblings, RenderContext ctx)
    {
        if (value is not JsonValue v || !v.TryGetValue(out double d)) return Number(value, ctx, def.Key);
        var money = def.Format == "money";
        if (money || MoneyKey().IsMatch(def.Key))
        {
            var code = Html.Str(siblings, "currency") is { Length: 3 } c && c.All(char.IsLetter) ? c.ToUpperInvariant() : CurrencyIn(def.Name) ?? "USD";
            // The schema's "money" format (the commerce catalog) is in minor units: 1850 is $18.50
            return Html.E(money && d % 1 == 0 ? Loomwork.Starter.Commerce.Money.Format((long)d, code, ctx.Locale) : Money(d, code, ctx));
        }
        if (UnitSuffix().Match(def.Key) is { Success: true } unit)
        {
            var word = unit.Groups[1].Value;
            return $"{Number(value, ctx)} {Html.E(d == 1 && word.EndsWith('s') ? word[..^1] : word)}";
        }
        // A unit the editor's note names moves to the value: "Weight (g)" 250 reads "Weight: 250 g"
        if (UnitNote().Match(def.Name) is { Success: true } note)
            return $"{Number(value, ctx)} {Html.E(note.Groups[1].Value)}";
        return Number(value, ctx, def.Key);
    }

    /// <summary>"$18,000", "€12.50": whole amounts without decimals; a currency without a known symbol as "CHF 1,200".</summary>
    public static string Money(double amount, string currency, RenderContext ctx)
    {
        var digits = amount % 1 == 0 ? 0 : 2;
        var nfi = (NumberFormatInfo)ctx.Culture.NumberFormat.Clone();
        nfi.CurrencyDecimalDigits = digits;
        nfi.NumberDecimalDigits = digits;
        if (Loomwork.Starter.Commerce.Money.Symbols.GetValueOrDefault(currency) is not { } symbol)
            return $"{currency} {amount.ToString("N", nfi)}";
        nfi.CurrencySymbol = symbol;
        return amount.ToString("C", nfi);
    }

    public static string Date(string? s, RenderContext ctx)
    {
        if (s is null) return "";
        if (!DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var d)) return Html.E(s);
        return $"<time datetime=\"{Html.E(s)}\">{Html.E(d.ToString("d MMMM yyyy", ctx.Culture))}</time>";
    }

    private static string Media(FieldDef def, JsonNode? value, JsonObject? siblings, RenderContext ctx)
    {
        var urls = value is JsonArray a ? a.Select(Html.Str).OfType<string>().ToList() : Html.Str(value) is { } one ? [one] : [];
        if (urls.Count == 0) return "";
        // Alt text: a parallel {key}_alt list (one per image), or one {key}_alt string
        var shared = Html.Str(siblings, def.Key + "_alt");
        if (urls.Count == 1)
        {
            var alt = Html.AltAt(siblings, def.Key) ?? Html.Str(siblings, "image_alt");
            var u = urls[0];
            if (!Html.IsImageUrl(u)) return $"<a href=\"{Html.Url(u)}\">{Html.E(Path.GetFileName(u.Split('?')[0]))}</a>";
            return $"<figure class=\"media\">{Lightbox.Link(Img.Tag(u, alt ?? "", ctx, sizes: "(min-width: 1024px) 960px, 100vw"), u, alt, ctx)}</figure>";
        }
        if (def.Key.Contains("logo", StringComparison.OrdinalIgnoreCase))
        {
            // Logos: a wrapping, evenly spaced grid, each whole at a bounded height; they are not enlarged.
            var logos = new StringBuilder("<div class=\"gallery-grid logo-grid\">");
            for (var i = 0; i < urls.Count; i++)
                logos.Append("<figure>").Append(Img.Tag(urls[i], ListAlt(siblings, def.Key, i) ?? $"{shared ?? def.Name} ({i + 1}/{urls.Count})", ctx, fallbackWidth: 320, fallbackHeight: 160, eager: false, sizes: "160px")).Append("</figure>");
            return logos.Append("</div>").ToString();
        }
        // A gallery: every image enlarges (alt text or not) and they browse together; captions fall back to the
        // item's title ("Kyoto — photo 2 of 5")
        var title = shared ?? Html.FirstStr(siblings, "title", "name", "heading") ?? ctx.Title;
        var sb = new StringBuilder("<div class=\"gallery-grid\" data-lightbox-group=\"\">");
        for (var i = 0; i < urls.Count; i++)
        {
            var alt = ListAlt(siblings, def.Key, i);
            sb.Append("<figure>")
              .Append(Lightbox.GalleryLink(Img.Tag(urls[i], alt ?? "", ctx, fallbackWidth: 800, fallbackHeight: 600, eager: false), urls[i], alt, title, i, urls.Count, ctx))
              .Append("</figure>");
        }
        return sb.Append("</div>").ToString();
    }

    /// <summary>The <paramref name="index"/>th entry of a parallel <c>{key}_alt</c> list; null without one.</summary>
    public static string? ListAlt(JsonObject? fields, string key, int index) =>
        fields?[key + "_alt"] is JsonArray list && index >= 0 && index < list.Count ? Html.Str(list[index]) : null;

    /// <summary>Expanded references (see <see cref="ReferenceExpander"/>) as cards; unresolved ids render nothing.</summary>
    public static string References(JsonNode? value, RenderContext ctx)
    {
        var refs = (value is JsonArray a ? a.OfType<JsonObject>() : value is JsonObject o ? [o] : [])
            .Where(r => r["_ref"] is not null).ToList();
        if (refs.Count == 0) return "";
        var sb = new StringBuilder("<ul class=\"card-grid\">");
        foreach (var r in refs) sb.Append("<li>").Append(Card(r, ctx)).Append("</li>");
        return sb.Append("</ul>").ToString();
    }

    public static string Card(JsonObject r, RenderContext ctx, int headingLevel = 3)
    {
        var href = Html.Str(r, "href");
        var title = Html.Str(r, "title") ?? "";
        var image = Html.Str(r, "image");
        var summary = Html.Str(r, "summary");
        // An item that lives at an anchor ("/work#bea-lindahl") has no page of its own: the card is the anchor
        // (once per page) and its title isn't a link. Questions keep their link: the FAQ page lists every one.
        string? anchor = null;
        if (href is not null && href.IndexOf('#') is var hash and > 0 && Html.Str(r, "type") != "faqs")
        {
            anchor = ctx.TakeId(href[(hash + 1)..]);
            href = null;
        }
        var sb = new StringBuilder(anchor is null ? "<article class=\"card\">" : $"<article class=\"card\" id=\"{Html.E(anchor)}\">");
        if (image is not null && Html.IsImageUrl(image))
        {
            var alt = Html.Str(r, "image_alt") ?? "";
            // Icons and logos are shown whole (an icon in a square, a logo at a bounded height), never cropped
            var item = r["fields"] as JsonObject;
            var fit = Html.Str(item, "logo") == image ? "logo"
                : Html.Str(item, "icon") == image || image.Split('?', '#')[0].EndsWith(".svg", StringComparison.OrdinalIgnoreCase) ? "icon" : null;
            var tag = Img.Tag(image, alt, ctx, fit is null ? "card__image" : $"card__image card__image--{fit}", 800, 600, eager: false,
                sizes: fit is null ? "(min-width: 768px) 33vw, 100vw" : "160px");
            // a card that links somewhere keeps its image a plain image; one that doesn't can enlarge it
            sb.Append(href is null && fit is null ? Lightbox.Link(tag, image, alt, ctx) : tag);
        }
        sb.Append("<div class=\"card__body\">");
        sb.Append($"<h{headingLevel} class=\"card__title\">");
        sb.Append(href is null ? Html.E(title) : $"<a href=\"{Html.Url(ctx.Href(href))}\">{Html.E(title)}</a>");
        sb.Append($"</h{headingLevel}>");
        if (summary is not null) sb.Append($"<p>{Html.E(summary)}</p>");
        return sb.Append("</div></article>").ToString();
    }

    private static string Repeater(FieldDef def, JsonNode? value, RenderContext ctx, ContentTypeDef? owner, int headingLevel)
    {
        if (value is not JsonArray items) return "";
        var rows = items.OfType<JsonObject>().ToList();
        if (rows.Count == 0) return "";
        var sb = new StringBuilder($"<ol class=\"repeater\" data-repeater=\"{Html.E(def.Key)}\">");
        foreach (var row in rows)
        {
            var defs = def.Fields ?? FieldInference.Infer(row);
            var summary = ItemSummary.From(row, new ContentTypeDef(def.Key, def.Name, false, defs, new Dictionary<string, ComponentDef>(), null));
            sb.Append("<li class=\"repeater__item\">");
            var skip = new HashSet<string>();
            if (summary.TitleKey is not null && defs.Any(d => d.Key == summary.TitleKey && d.Type == "short_text"))
            {
                sb.Append($"<p class=\"repeater__title\">{Html.E(summary.Title)}</p>");
                skip.Add(summary.TitleKey);
            }
            Fields(sb, row, defs, ctx, owner, skip, Math.Min(headingLevel, 6), row: true);
            sb.Append("</li>");
        }
        return sb.Append("</ol>").ToString();
    }

    /// <summary>Alt texts (single or lists) are shown with their images; a *_url with a matching *_label is shown as the label's link.</summary>
    private static bool Consumed(FieldDef def, JsonObject fields, IReadOnlyList<FieldDef> defs)
    {
        var k = def.Key;
        if (k is "slug" or "sort_order") return true;
        // One alt text for a media field under another name ("images" with "image_alt") is shown with the images
        if (k == "image_alt" && defs.Any(d => d.Type == "media")) return true;
        if (k.EndsWith("_alt", StringComparison.Ordinal))
        {
            var target = k[..^4];
            if (defs.Any(d => d.Key == target && d.Type == "media") || !IsEmpty(fields[target])) return true;
        }
        if (k.EndsWith("_url", StringComparison.Ordinal) && fields[k[..^4] + "_label"] is not null) return true;
        return false;
    }

    private static (string Label, string Url)? PairedLink(FieldDef def, JsonObject fields)
    {
        if (!def.Key.EndsWith("_label", StringComparison.Ordinal)) return null;
        var url = Html.Str(fields, def.Key[..^6] + "_url");
        var label = Html.Str(fields, def.Key);
        return url is null || label is null ? null : (label, url);
    }

    public static bool IsEmpty(JsonNode? v) => v switch
    {
        null => true,
        JsonArray a => a.Count == 0,
        JsonObject o => o.Count == 0,
        JsonValue x => x.GetValueKind() == JsonValueKind.Null || (x.GetValueKind() == JsonValueKind.String && string.IsNullOrWhiteSpace(x.ToString())),
        _ => false,
    };
}
