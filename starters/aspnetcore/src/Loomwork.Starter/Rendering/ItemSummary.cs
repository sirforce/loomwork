using System.Text.Json.Nodes;
using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Rendering;

/// <summary>Title, image and summary of any page or collection item, picked by field names and types.</summary>
public sealed record ItemSummary(string Title, string? Image, string? ImageAlt, string? Summary, string? TitleKey, string? ImageKey, string? SummaryKey)
{
    public static readonly string[] TitleKeys = ["title", "name", "question", "headline", "heading", "label", "version"];
    public static readonly string[] SummaryKeys = ["summary", "subheadline", "intro", "excerpt", "tagline", "description", "text", "answer", "bio", "quote"];
    public static readonly string[] ImageKeys = ["hero_image", "image", "featured_image", "cover_image", "photo", "portrait", "logo", "avatar", "thumbnail"];

    public static ItemSummary From(JsonObject? fields, ContentTypeDef? def, string? fallbackTitle = null)
    {
        fields ??= new JsonObject();
        var defs = def?.Fields ?? FieldInference.Infer(fields);

        string? titleKey = TitleKeys.FirstOrDefault(k => Html.Str(fields, k) is not null)
            ?? defs.FirstOrDefault(f => f.Type == "short_text" && !IsAuxKey(f.Key) && Html.Str(fields, f.Key) is not null)?.Key;
        var title = titleKey is null ? fallbackTitle ?? "" : Html.Str(fields, titleKey)!;

        string? imageKey = ImageKeys.FirstOrDefault(k => FirstUrl(fields[k]) is not null)
            ?? defs.FirstOrDefault(f => f.Type == "media" && FirstUrl(fields[f.Key]) is { } u && Html.IsImageUrl(u))?.Key;
        var image = imageKey is null ? null : FirstUrl(fields[imageKey]);
        var alt = imageKey is null ? null : Html.AltAt(fields, imageKey) ?? Html.Str(fields, "image_alt") ?? title;

        var summaryKey = SummaryKeys.FirstOrDefault(k => k != titleKey && Html.Str(fields, k) is not null)
            ?? defs.FirstOrDefault(f => f.Type is "long_text" or "wysiwyg" && Html.Str(fields, f.Key) is not null)?.Key;
        var summary = summaryKey is null ? null : Html.Truncate(Html.StripTags(Html.Str(fields, summaryKey)), 180);

        return new ItemSummary(title, image, alt, summary, titleKey, imageKey, summaryKey);
    }

    public static string? FirstUrl(JsonNode? node) => node switch
    {
        JsonArray a => a.Select(Html.Str).FirstOrDefault(s => s is not null),
        _ => Html.Str(node),
    };

    /// <summary>Keys that support another field rather than stand alone: alt texts, URLs paired with labels, slugs.</summary>
    public static bool IsAuxKey(string key) =>
        key.EndsWith("_alt", StringComparison.Ordinal) || key.EndsWith("_url", StringComparison.Ordinal) ||
        key is "slug" or "sort_order" or "id";
}
