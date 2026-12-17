using System.Text.Json;
using System.Text.Json.Nodes;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Cms;

/// <summary>
/// Resolves references against the API: numeric collection item ids (looked up in the collection's items),
/// "/v2/pages/{type}/{slug}/" paths (fetched), and pages and collection items the API already expanded.
/// </summary>
public sealed class ApiReferenceSource(CmsData data, SchemaRegistry schema, RouteIndex routes, string locale) : IReferenceSource
{
    public async Task<RefTarget?> ResolveAsync(FieldDef field, JsonNode raw, CancellationToken ct)
    {
        switch (raw)
        {
            case JsonObject o when o["fields"] is JsonObject fields && Html.Str(o, "slug") is { } slug:
            {
                var type = schema.PageType(Html.Str(o, "page_type") ?? field.PageType);
                return new RefTarget(fields, type, PagePath(type, slug, fields), Html.Humanize(slug));
            }
            case JsonValue v when Html.Str(v) is { } s && s.StartsWith("/v2/pages/", StringComparison.Ordinal):
            {
                var parts = s.Split('/', StringSplitOptions.RemoveEmptyEntries); // v2, pages, type, slug
                if (parts.Length < 4) return null;
                var page = await data.PageAsync(parts[2], parts[3], locale, ct);
                if (page is null || CmsData.ToNode(page.Fields) is not JsonObject fields) return null;
                var type = schema.PageType(parts[2]);
                return new RefTarget(fields, type, PagePath(type, page.Slug, fields), CmsData.PageTitle(page, fields));
            }
            case JsonObject item when field.CollectionKey is not null && ExpandedItemId(item) is int expandedId:
            {
                // A collection item the API already expanded (levels >= 2)
                var key = field.CollectionKey;
                var fields = (JsonObject)item.DeepClone();
                fields.Remove("meta");
                var col = schema.Collection(key);
                return new RefTarget(fields, col, ItemPath(col, fields, expandedId));
            }
            case JsonValue v when field.CollectionKey is { } key && int.TryParse(Html.Str(v), out var id):
            {
                var item = (await data.ItemsAsync(key, locale, ct)).FirstOrDefault(i => CmsData.ItemId(i) == id);
                if (item is null) return null;
                var fields = (JsonObject)item.DeepClone();
                fields.Remove("meta");
                var col = schema.Collection(key);
                return new RefTarget(fields, col, ItemPath(col, fields, id));
            }
            default:
                return null;
        }
    }

    private static int? ExpandedItemId(JsonObject item) =>
        item["meta"] is JsonObject meta && meta["id"] is JsonValue id && int.TryParse(Html.Str(id), out var n) ? n : null;

    private static string? PagePath(ContentTypeDef? type, string slug, JsonObject fields) =>
        UrlPatterns.Build(type?.UrlPattern ?? "/{slug}", slug, fields);

    /// <summary>A detail page, or an anchor on a page that exists ("/faq#slug"); otherwise no link.</summary>
    private string? ItemPath(ContentTypeDef? col, JsonObject fields, int id)
    {
        if (col?.UrlPattern is not { } pattern) return null;
        var slug = Html.Str(fields, "slug") ?? id.ToString();
        if (UrlPatterns.IsDetail(pattern)) return routes.FindItem(col.Key, id)?.Path ?? UrlPatterns.Build(pattern, slug, fields);
        var prefix = UrlPatterns.Prefix(pattern);
        if (prefix is null || (routes.Find(prefix) is null && prefix != routes.FaqPath)) return null;
        return UrlPatterns.Build(pattern, slug, fields);
    }
}
