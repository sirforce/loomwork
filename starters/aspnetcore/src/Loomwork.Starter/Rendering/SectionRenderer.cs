using System.Text;
using System.Text.Json.Nodes;
using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Rendering;

/// <summary>
/// Renders one entry of a component_picker ("sections"). The eight core components every sample set shares have
/// their own markup; any other component (product_highlight, pricing_table, …) is rendered from its schema.
/// </summary>
public static class SectionRenderer
{
    public static readonly string[] CoreComponents =
        ["rich_text", "feature_grid", "image_text", "gallery", "stats", "quote", "cta_banner", "faq_list"];

    public static string Render(JsonObject section, ContentTypeDef? owner, RenderContext ctx)
    {
        var sb = new StringBuilder();
        Render(sb, section, owner, ctx);
        return sb.ToString();
    }

    public static void Render(StringBuilder sb, JsonObject section, ContentTypeDef? owner, RenderContext ctx)
    {
        var type = Html.Str(section, "type") ?? "unknown";
        var f = section["fields"] as JsonObject ?? new JsonObject();
        if (type == "social_links")
        {
            SocialLinksSection(sb, f, ctx);
            return;
        }
        // Build the inner markup first so list sections with no items can omit the whole <section>.
        var inner = new StringBuilder();
        inner.Append(ctx.NoteFor(type, f));
        var before = inner.Length;
        switch (type)
        {
            case "rich_text": RichText(inner, f); break;
            case "feature_grid": FeatureGrid(inner, f, ctx); break;
            case "image_text": ImageText(inner, f, ctx); break;
            case "gallery": Gallery(inner, f, ctx); break;
            case "stats": Stats(inner, f); break;
            case "quote": Quote(inner, f, ctx); break;
            case "cta_banner": CtaBanner(inner, f, ctx); break;
            case "faq_list": FaqList(inner, f, ctx); break;
            default: Generic(inner, type, f, owner, ctx); break;
        }
        if (inner.Length == before && IsEmptyListSection(type, f)) return;

        var bg = type == "cta_banner" ? $" section--{Html.E(Html.Slugify(Html.Str(f, "background") ?? "primary"))}" : "";
        sb.Append($"<section class=\"section section--{Html.E(type)}{bg}\" data-section=\"{Html.E(type)}\"");
        if (!CoreComponents.Contains(type)) sb.Append(FieldRenderer.SettingAttributes(f));
        // A target for in-page links ("#open-roles"): the section's anchor field, or its heading, the first time it appears
        var id = (Html.Str(f, "anchor") is { } named ? ctx.TakeId(named) : null) ?? ctx.TakeId(Html.Str(f, "heading"));
        if (id is not null) sb.Append($" id=\"{Html.E(id)}\"");
        if (Html.Str(f, "heading") is { } heading) sb.Append($" aria-label=\"{Html.E(heading)}\"");
        sb.Append("><div class=\"container\">");
        sb.Append(inner);
        sb.Append("</div></section>");
    }

    /// <summary>
    /// The <c>social_links</c> section (spec 062): heading, intro and an icon-and-label list of its own links (<c>network</c>
    /// or the older <c>platform</c>, <c>label</c>, <c>url</c>; site paths allowed), or the site's profiles when it has none.
    /// Nothing at all when neither has a link.
    /// </summary>
    private static void SocialLinksSection(StringBuilder sb, JsonObject f, RenderContext ctx)
    {
        var own = Social.SocialLinks(f["links"], allowPaths: true);
        var links = Demo.DemoNotices.SocialLinks(own.Count > 0 ? own : ctx.SiteSocial, ctx);
        if (links.Count == 0) return;
        var heading = Html.Str(f, "heading");
        var anchor = Html.Str(f, "anchor") is { } a && Html.Slugify(a) is { Length: > 0 } slug ? $" id=\"{Html.E(slug)}\"" : "";
        sb.Append($"<section class=\"section section--social_links\" data-section=\"social_links\"{anchor}");
        if (heading is not null) sb.Append($" aria-label=\"{Html.E(heading)}\"");
        sb.Append("><div class=\"container\">");
        sb.Append(ctx.NoteFor("social_links", f));
        Heading(sb, f);
        Intro(sb, f);
        // Site paths in a section's own list (a newsletter form) get the locale prefix, like every other site link.
        var localized = links.Select(l => l.Url.StartsWith('/') ? l with { Url = ctx.Href(l.Url) } : l).ToList();
        sb.Append(Social.SocialLinksHtml(localized, heading, "lw-social--section"));
        sb.Append("</div></section>");
    }

    private static void Heading(StringBuilder sb, JsonObject f, string key = "heading")
    {
        if (Html.Str(f, key) is { } h) sb.Append($"<h2 class=\"section__heading\">{Html.E(h)}</h2>");
    }

    private static void Intro(StringBuilder sb, JsonObject f, string key = "intro")
    {
        if (Html.Str(f, key) is { } i) sb.Append($"<div class=\"section__intro\">{FieldRenderer.Paragraphs(i)}</div>");
    }

    private static void Button(StringBuilder sb, string? label, string? url, RenderContext ctx, string variant = "primary")
    {
        if (label is null || url is null) return;
        sb.Append($"<a class=\"button button--{variant}\" href=\"{Html.Url(ctx.ActionHref(label, url))}\">{Html.E(label)}</a>");
    }

    private static void RichText(StringBuilder sb, JsonObject f)
    {
        sb.Append("<div class=\"measure\">");
        Heading(sb, f);
        if (Html.Str(f, "body") is { } body) sb.Append($"<div class=\"prose\">{SafeHtml.Rich(body)}</div>");
        sb.Append("</div>");
    }

    private static void FeatureGrid(StringBuilder sb, JsonObject f, RenderContext ctx)
    {
        Heading(sb, f);
        Intro(sb, f);
        var cols = Html.Str(f, "columns") is { } c && int.TryParse(c, out var n) && n is >= 2 and <= 4 ? n : 3;
        sb.Append($"<ul class=\"feature-grid cols-{cols}\">");
        foreach (var item in (f["items"] as JsonArray ?? []).OfType<JsonObject>())
        {
            sb.Append("<li class=\"feature\">");
            if (Html.Str(item, "icon") is { } icon && Html.IsImageUrl(icon))
                sb.Append(Img.Tag(icon, Html.AltAt(item, "icon") ?? "", ctx, "feature__icon", 48, 48, eager: false));
            if (Html.Str(item, "title") is { } t) sb.Append($"<h3 class=\"feature__title\">{Html.E(t)}</h3>");
            if (Html.Str(item, "text") is { } text) sb.Append(FieldRenderer.Paragraphs(text));
            if (Html.Str(item, "link_url") is { } url)
                sb.Append($"<a class=\"feature__link\" href=\"{Html.Url(ctx.Href(url))}\">{Html.E(Html.Str(item, "link_label") ?? ctx.T("learn_more"))}<span class=\"visually-hidden\">: {Html.E(Html.Str(item, "title"))}</span></a>");
            sb.Append("</li>");
        }
        sb.Append("</ul>");
    }

    private static void ImageText(StringBuilder sb, JsonObject f, RenderContext ctx)
    {
        var right = Html.Str(f, "image_position") == "right";
        sb.Append($"<div class=\"split{(right ? " split--reverse" : "")}\">");
        if (Html.Str(f, "image") is { } img)
        {
            var alt = Html.AltAt(f, "image") ?? "";
            sb.Append("<div class=\"split__media\">").Append(Lightbox.Link(Img.Tag(img, alt, ctx, sizes: "(min-width: 768px) 50vw, 100vw"), img, alt, ctx)).Append("</div>");
        }
        sb.Append("<div class=\"split__text\">");
        Heading(sb, f);
        if (Html.Str(f, "body") is { } body) sb.Append($"<div class=\"prose\">{SafeHtml.Rich(body)}</div>");
        Button(sb, Html.Str(f, "cta_label"), Html.Str(f, "cta_url"), ctx, "secondary");
        sb.Append("</div></div>");
    }

    private static void Gallery(StringBuilder sb, JsonObject f, RenderContext ctx)
    {
        Heading(sb, f);
        var images = (f["images"] as JsonArray)?.Select(Html.Str).OfType<string>().ToList()
            ?? (Html.Str(f, "images") is { } one ? [one] : []);
        var caption = Html.Str(f, "caption");
        // Every image enlarges and they browse together; alt text from images_alt, captions fall back to the
        // section heading or the page title ("Market — photo 2 of 5")
        var shared = Html.Str(f, "images_alt");
        var title = (images.Count > 1 ? shared : null) ?? Html.Str(f, "heading") ?? ctx.Title;
        sb.Append("<figure class=\"gallery\"><div class=\"gallery-grid\" data-lightbox-group=\"\">");
        for (var i = 0; i < images.Count; i++)
        {
            var alt = FieldRenderer.ListAlt(f, "images", i) ?? (images.Count == 1 ? shared ?? caption : null);
            sb.Append(Lightbox.GalleryLink(Img.Tag(images[i], alt ?? "", ctx, null, 800, 600, eager: false, sizes: "(min-width: 768px) 33vw, 50vw"),
                images[i], alt, title, i, images.Count, ctx));
        }
        sb.Append("</div>");
        if (caption is not null) sb.Append($"<figcaption>{Html.E(caption)}</figcaption>");
        sb.Append("</figure>");
    }

    private static void Stats(StringBuilder sb, JsonObject f)
    {
        Heading(sb, f);
        sb.Append("<dl class=\"stats\">");
        foreach (var item in (f["items"] as JsonArray ?? []).OfType<JsonObject>())
            sb.Append($"<div class=\"stat\"><dt>{Html.E(Html.Str(item, "label"))}</dt><dd>{Html.E(Html.Str(item, "value"))}</dd></div>");
        sb.Append("</dl>");
    }

    private static void Quote(StringBuilder sb, JsonObject f, RenderContext ctx)
    {
        sb.Append("<figure class=\"quote\">");
        if (Html.Str(f, "image") is { } img)
            sb.Append(Img.Tag(img, Html.AltAt(f, "image") ?? Html.Str(f, "attribution") ?? "", ctx, "quote__image", 96, 96, eager: false));
        sb.Append($"<blockquote>{FieldRenderer.Paragraphs(Html.Str(f, "quote"))}</blockquote>");
        if (Html.Str(f, "attribution") is { } who)
        {
            sb.Append($"<figcaption><span class=\"quote__name\">{Html.E(who)}</span>");
            if (Html.Str(f, "role") is { } role) sb.Append($"<span class=\"quote__role\">{Html.E(role)}</span>");
            sb.Append("</figcaption>");
        }
        sb.Append("</figure>");
    }

    private static void CtaBanner(StringBuilder sb, JsonObject f, RenderContext ctx)
    {
        sb.Append("<div class=\"cta\">");
        Heading(sb, f);
        if (Html.Str(f, "text") is { } text) sb.Append(FieldRenderer.Paragraphs(text));
        Button(sb, Html.Str(f, "button_label"), Html.Str(f, "button_url"), ctx, "primary");
        sb.Append("</div>");
    }

    /// <summary>Questions from the faqs collection (references expanded by <see cref="ReferenceExpander"/>).</summary>
    private static void FaqList(StringBuilder sb, JsonObject f, RenderContext ctx)
    {
        sb.Append("<div class=\"measure\">");
        Heading(sb, f);
        Intro(sb, f);
        var refs = (f["faqs"] as JsonArray ?? []).OfType<JsonObject>().Where(r => r["_ref"] is not null).ToList();
        FaqItems(sb, refs.Select(r => r["fields"] as JsonObject).OfType<JsonObject>());
        sb.Append("</div>");
    }

    /// <summary>Question and answer pairs as disclosure widgets, each with an id anchor (/faq#slug).</summary>
    public static void FaqItems(StringBuilder sb, IEnumerable<JsonObject> faqs)
    {
        sb.Append("<div class=\"faq\">");
        foreach (var q in faqs)
        {
            var question = Html.Str(q, "question") ?? Html.Str(q, "title") ?? "";
            var id = Html.Str(q, "slug") ?? Html.Slugify(question);
            sb.Append($"<details class=\"faq__item\" id=\"{Html.E(id)}\"><summary>{Html.E(question)}</summary>");
            var answer = Html.Str(q, "answer") ?? "";
            sb.Append(answer.Contains('<') ? $"<div class=\"prose\">{SafeHtml.Rich(answer)}</div>" : FieldRenderer.Paragraphs(answer));
            sb.Append("</details>");
        }
        sb.Append("</div>");
    }

    /// <summary>Any other component: heading and intro, then each field by its type (references become cards).</summary>
    private static void Generic(StringBuilder sb, string type, JsonObject f, ContentTypeDef? owner, RenderContext ctx)
    {
        // List sections with no items (e.g. latest_posts without a filled posts list) stay off the page.
        if (IsEmptyListSection(type, f)) return;

        var titleKey = Html.Str(f, "heading") is not null ? "heading" : Html.Str(f, "title") is not null ? "title" : null;
        if (Html.Str(f, "eyebrow") is { } eyebrow) sb.Append($"<p class=\"eyebrow\">{Html.E(eyebrow)}</p>");
        if (titleKey is not null) Heading(sb, f, titleKey);
        var introKey = new[] { "intro", "subheading", "text", "description" }.FirstOrDefault(k => Html.Str(f, k) is { } s && !s.Contains('<'));
        if (introKey is not null) Intro(sb, f, introKey);
        var defs = owner?.Component(type)?.Fields ?? FieldInference.Infer(f);
        var skip = new HashSet<string> { "eyebrow", "caption", "limit", "anchor" };
        if (titleKey is not null) skip.Add(titleKey);
        if (introKey is not null) skip.Add(introKey);
        // The caption belongs under the section's (last) image or gallery; without one it closes the section.
        var caption = Html.Str(f, "caption");
        var media = defs.LastOrDefault(d => d.Type == "media" && ItemSummary.FirstUrl(f[d.Key]) is { } u && Html.IsImageUrl(u))?.Key;
        FieldRenderer.Fields(sb, f, defs, ctx, owner, skip, 3, labelReferences: false,
            caption: caption is not null && media is not null ? (media, caption) : null);
        if (caption is not null && media is null) sb.Append($"<p class=\"section__caption\">{Html.E(caption)}</p>");
    }

    /// <summary>
    /// Sections that exist only to list items (journal posts, related work, …). Without items they would show a
    /// heading and intro alone; skip them instead.
    /// </summary>
    public static bool IsEmptyListSection(string type, JsonObject f)
    {
        if (type is not ("latest_posts" or "post_list" or "related_posts")) return false;
        foreach (var key in new[] { "posts", "items", "entries" })
            if (f[key] is JsonArray { Count: > 0 }) return false;
        return true;
    }
}
