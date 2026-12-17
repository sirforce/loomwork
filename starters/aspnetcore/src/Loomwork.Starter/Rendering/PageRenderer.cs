using System.Text;
using System.Text.Json.Nodes;
using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Rendering;

/// <summary>
/// Renders a whole page or collection item from its fields and schema: a hero from the title, summary, image and
/// call-to-action fields, contact details when present, then every other field in schema order, with
/// component_picker sections rendered by <see cref="SectionRenderer"/>.
/// </summary>
public static class PageRenderer
{
    private static readonly string[] HeadlineKeys = ["headline", "title", "name", "question"];
    private static readonly string[] SubKeys = ["subheadline", "summary", "intro", "excerpt", "tagline"];
    private static readonly string[] ContactKeys = ["email", "phone", "address", "hours"];

    public static string Render(JsonObject fields, ContentTypeDef? def, string fallbackTitle, RenderContext ctx, string? kind = null)
    {
        var defs = def?.Fields ?? FieldInference.Infer(fields);
        var skip = new HashSet<string>();
        var sb = new StringBuilder($"<article class=\"page page--{Html.E(kind ?? def?.Key ?? "page")}\">");
        Hero(sb, fields, defs, fallbackTitle, ctx, skip, kind == "item");
        if (ctx.NoteFor(def?.Key ?? kind, fields, deep: false) is { Length: > 0 } note) sb.Append("<div class=\"container\">").Append(note).Append("</div>");
        Contact(sb, fields, ctx, skip);

        var pending = new List<FieldDef>();
        void Flush()
        {
            if (pending.Count == 0) return;
            var block = new StringBuilder();
            FieldRenderer.Fields(block, fields, pending, ctx, def, skip, 2);
            if (block.Length > 0) sb.Append("<div class=\"section section--fields\"><div class=\"container measure-wide\">").Append(block).Append("</div></div>");
            pending.Clear();
        }
        foreach (var f in defs)
        {
            if (skip.Contains(f.Key)) continue;
            if (f.Type == "component_picker")
            {
                Flush();
                if (fields[f.Key] is JsonArray sections)
                    foreach (var s in sections.OfType<JsonObject>()) SectionRenderer.Render(sb, s, def, ctx);
                continue;
            }
            pending.Add(f);
        }
        Flush();
        return sb.Append("</article>").ToString();
    }

    private static void Hero(StringBuilder sb, JsonObject f, IReadOnlyList<FieldDef> defs, string fallbackTitle, RenderContext ctx, HashSet<string> skip, bool detail)
    {
        var headlineKey = HeadlineKeys.FirstOrDefault(k => Html.Str(f, k) is not null && IsText(defs, k));
        var headline = headlineKey is null ? fallbackTitle : Html.Str(f, headlineKey)!;
        ctx.Title = headline;
        if (headlineKey is not null) skip.Add(headlineKey);

        var subKey = SubKeys.FirstOrDefault(k => Html.Str(f, k) is { } s && !s.Contains('<') && IsText(defs, k));
        if (subKey is not null) skip.Add(subKey);

        var imageKey = ItemSummary.ImageKeys.FirstOrDefault(k => ItemSummary.FirstUrl(f[k]) is { } u && Html.IsImageUrl(u) && !IsMultiple(defs, k));
        var image = imageKey is null ? null : ItemSummary.FirstUrl(f[imageKey]);
        if (imageKey is not null) { skip.Add(imageKey); skip.Add(imageKey + "_alt"); }

        // A notice for visitors (opening news, a closure) is a banner above the hero; an eyebrow is a line above the title.
        if (Html.Str(f, "announcement") is { } announcement)
        {
            sb.Append($"<div class=\"announcement-bar\"><div class=\"container\"><p class=\"announcement\" role=\"note\">{Html.E(announcement)}</p></div></div>");
            skip.Add("announcement");
        }
        var eyebrowKey = new[] { "eyebrow", "hero_eyebrow" }.FirstOrDefault(k => Html.Str(f, k) is not null);
        if (eyebrowKey is not null) skip.Add(eyebrowKey);

        sb.Append($"<header class=\"hero{(image is null ? " hero--plain" : "")}\"><div class=\"container hero__inner\">");
        sb.Append("<div class=\"hero__text\">");
        if (eyebrowKey is not null) sb.Append($"<p class=\"eyebrow\">{Html.E(Html.Str(f, eyebrowKey))}</p>");
        sb.Append($"<h1>{Html.E(headline)}</h1>");
        if (subKey is not null) sb.Append($"<p class=\"hero__lead\">{Html.E(Html.Str(f, subKey))}</p>");

        var ctas = new StringBuilder();
        foreach (var (prefix, variant) in new[] { ("primary_cta", "primary"), ("secondary_cta", "secondary"), ("cta", "primary") })
        {
            var label = Html.Str(f, prefix + "_label");
            var url = Html.Str(f, prefix + "_url");
            if (label is null || url is null) continue;
            ctas.Append($"<a class=\"button button--{variant}\" href=\"{Html.Url(ctx.ActionHref(label, url))}\">{Html.E(label)}</a>");
            skip.Add(prefix + "_label");
            skip.Add(prefix + "_url");
        }
        if (ctas.Length > 0) sb.Append("<div class=\"hero__actions\">").Append(ctas).Append("</div>");
        sb.Append("</div>");
        if (image is not null)
        {
            var alt = Html.AltAt(f, imageKey!) ?? Html.Str(f, "image_alt") ?? headline;
            if (imageKey == "image") skip.Add("image_alt");
            var tag = Img.Tag(image, alt, ctx, "hero__image", 1600, 1000, eager: true, sizes: "(min-width: 1024px) 50vw, 100vw");
            // A page's hero image is decoration; a collection item's main image (a dish, a destination) is the content
            // and opens in the lightbox, unless it is a portrait, avatar or logo.
            var zoomable = detail && imageKey is not ("portrait" or "avatar" or "logo" or "thumbnail");
            sb.Append("<div class=\"hero__media\">").Append(zoomable ? Lightbox.Link(tag, image, alt, ctx) : tag).Append("</div>");
            ctx.SkipEager();
        }
        sb.Append("</div></header>");
    }

    /// <summary>contact-page fields: email, phone, address, hours, a map image and an enquiry form.</summary>
    private static void Contact(StringBuilder sb, JsonObject f, RenderContext ctx, HashSet<string> skip)
    {
        if (!ContactKeys.Any(k => Html.Str(f, k) is not null)) return;
        sb.Append("<section class=\"section section--contact\"><div class=\"container contact\">");
        sb.Append("<div class=\"contact__details\"><dl class=\"facts facts--stacked\">");
        foreach (var k in ContactKeys)
        {
            if (Html.Str(f, k) is not { } v) continue;
            skip.Add(k);
            var html = k switch
            {
                "email" => $"<a href=\"mailto:{Html.E(v)}\">{Html.E(v)}</a>",
                "phone" => $"<a href=\"tel:{Html.E(v.Replace(" ", ""))}\">{Html.E(v)}</a>",
                _ => FieldRenderer.Paragraphs(v),
            };
            sb.Append($"<div><dt>{Html.E(ctx.T(k))}</dt><dd>{html}</dd></div>");
        }
        sb.Append("</dl>");
        if (Html.Str(f, "map_image") is { } map)
        {
            var mapAlt = Html.AltAt(f, "map_image") ?? "";
            sb.Append(Lightbox.Link(Img.Tag(map, mapAlt, ctx, "contact__map", 1200, 800, eager: false), map, mapAlt, ctx));
            skip.Add("map_image");
            skip.Add("map_image_alt");
        }
        sb.Append("</div>");

        var heading = Html.Str(f, "form_heading");
        if (heading is not null || Html.Str(f, "form_intro") is not null || ctx.ContactFormHtml is not null)
        {
            skip.UnionWith(["form_heading", "form_intro", "form_topics"]);
            sb.Append("<div class=\"contact__form\">");
            if (heading is not null) sb.Append($"<h2>{Html.E(heading)}</h2>");
            if (Html.Str(f, "form_intro") is { } intro) sb.Append(FieldRenderer.Paragraphs(intro));
            // The form itself is on /contact (the CMS "contact" form, sent through the site's server).
            sb.Append(ctx.ContactFormHtml ?? $"<p><a class=\"button button--primary\" href=\"{Html.Url(ctx.Href("/contact"))}\">{Html.E(ctx.T("write_to_us"))}</a></p>");
            sb.Append("</div>");
        }
        sb.Append("</div></section>");
    }

    private static bool IsText(IReadOnlyList<FieldDef> defs, string key) =>
        defs.FirstOrDefault(d => d.Key == key) is not { } d || d.Type is "short_text" or "long_text";

    private static bool IsMultiple(IReadOnlyList<FieldDef> defs, string key) =>
        defs.FirstOrDefault(d => d.Key == key)?.Multiple == true;
}
