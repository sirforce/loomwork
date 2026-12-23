using System.Text.Json.Nodes;

namespace Loomwork.Starter.Cms;

/// <summary>One field of a page type, collection, component or repeater.</summary>
public sealed record FieldDef(
    string Key,
    string Name,
    string Type,
    bool Multiple = false,
    IReadOnlyList<string>? Options = null,
    IReadOnlyList<FieldDef>? Fields = null,
    IReadOnlyList<string>? Components = null,
    string? ReferenceType = null,
    string? CollectionKey = null,
    string? PageType = null,
    string? Format = null)
{
    public static FieldDef Parse(JsonNode node)
    {
        var o = node.AsObject();
        return new FieldDef(
            Key: (string?)o["key"] ?? "",
            Name: (string?)o["name"] ?? (string?)o["key"] ?? "",
            Type: (string?)o["type"] ?? "short_text",
            Multiple: o["multiple"] is JsonValue m && m.TryGetValue(out bool b) && b,
            Options: o["options"] is JsonArray opts ? opts.Select(x => x?.ToString() ?? "").ToList() : null,
            Fields: o["fields"] is JsonArray fs ? fs.Where(f => f is not null).Select(f => Parse(f!)).ToList() : null,
            Components: o["components"] is JsonArray cs ? cs.Select(x => x?.ToString() ?? "").ToList() : null,
            ReferenceType: (string?)o["reference_type"],
            CollectionKey: (string?)o["collection_key"],
            PageType: (string?)o["page_type"],
            Format: (string?)o["format"]);
    }
}

public sealed record ComponentDef(string Key, string Name, IReadOnlyList<FieldDef> Fields);

/// <summary>A page type or a collection, with its fields, components and SEO settings.</summary>
public sealed record ContentTypeDef(
    string Key,
    string Name,
    bool IsCollection,
    IReadOnlyList<FieldDef> Fields,
    IReadOnlyDictionary<string, ComponentDef> Components,
    string? UrlPattern)
{
    public FieldDef? Field(string key) => Fields.FirstOrDefault(f => f.Key == key);

    public ComponentDef? Component(string key) => Components.TryGetValue(key, out var c) ? c : null;

    public static ContentTypeDef Parse(JsonNode node, bool isCollection)
    {
        var o = node.AsObject();
        var key = (string?)(isCollection ? o["key"] : o["slug"]) ?? "";
        var schema = o["schema"] as JsonObject ?? new JsonObject();
        var fields = (schema["fields"] as JsonArray ?? []).Where(f => f is not null).Select(f => FieldDef.Parse(f!)).ToList();
        var components = new Dictionary<string, ComponentDef>();
        if (schema["components"] is JsonObject comps)
            foreach (var (ck, cv) in comps)
            {
                if (cv is not JsonObject c) continue;
                var cf = (c["fields"] as JsonArray ?? []).Where(f => f is not null).Select(f => FieldDef.Parse(f!)).ToList();
                components[ck] = new ComponentDef(ck, (string?)c["name"] ?? ck, cf);
            }
        var pattern = (string?)schema["seo"]?["url_pattern"];
        return new ContentTypeDef(key, (string?)o["name"] ?? key, isCollection, fields, components, pattern);
    }
}

/// <summary>Every page type and collection of the environment, read from the API at runtime.</summary>
public sealed class SchemaRegistry(IEnumerable<ContentTypeDef> pageTypes, IEnumerable<ContentTypeDef> collections)
{
    public IReadOnlyList<ContentTypeDef> PageTypes { get; } = pageTypes.ToList();
    public IReadOnlyList<ContentTypeDef> Collections { get; } = collections.ToList();

    public ContentTypeDef? PageType(string? slug) => PageTypes.FirstOrDefault(t => t.Key == slug);
    public ContentTypeDef? Collection(string? key) => Collections.FirstOrDefault(t => t.Key == key);

    /// <summary>Builds the registry from the admin schema lists (or a sample set's schema.json).</summary>
    public static SchemaRegistry Parse(JsonArray pageTypes, JsonArray collections) =>
        new(pageTypes.Where(n => n is not null).Select(n => ContentTypeDef.Parse(n!, false)),
            collections.Where(n => n is not null).Select(n => ContentTypeDef.Parse(n!, true)));

    public static readonly SchemaRegistry Empty = new([], []);
}
