using System.Text.Json.Nodes;
using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Rendering;

/// <summary>A referenced page or collection item, found by an <see cref="IReferenceSource"/>.</summary>
public sealed record RefTarget(JsonObject Fields, ContentTypeDef? Type, string? Href, string? FallbackTitle = null);

/// <summary>Looks up what a reference value points at (an id, an API path, an expanded object, …).</summary>
public interface IReferenceSource
{
    Task<RefTarget?> ResolveAsync(FieldDef field, JsonNode raw, CancellationToken ct);
}

/// <summary>
/// Replaces reference values in a fields tree with card-ready objects:
/// <c>{ "_ref": true, "href", "title", "image", "image_alt", "summary", "fields" }</c>.
/// Walks components, component pickers and repeaters, so references inside sections are expanded too.
/// Values that can't be resolved are left as they are, and renderers skip them.
/// </summary>
public static class ReferenceExpander
{
    public static async Task ExpandAsync(JsonObject fields, IReadOnlyList<FieldDef> defs, ContentTypeDef? owner,
        IReferenceSource source, CancellationToken ct = default)
    {
        foreach (var def in defs)
        {
            var value = fields[def.Key];
            if (value is null) continue;
            switch (def.Type)
            {
                case "reference":
                    if (value is JsonArray arr)
                    {
                        for (var i = 0; i < arr.Count; i++)
                            if (arr[i] is { } item && await ExpandOne(def, item, source, ct) is { } expanded) arr[i] = expanded;
                    }
                    else if (await ExpandOne(def, value, source, ct) is { } expanded) fields[def.Key] = expanded;
                    break;
                case "component" when value is JsonObject obj:
                    await ExpandAsync(obj, def.Fields ?? owner?.Component(def.Key)?.Fields ?? FieldInference.Infer(obj), owner, source, ct);
                    break;
                case "repeater" when value is JsonArray rows:
                    foreach (var row in rows.OfType<JsonObject>())
                        await ExpandAsync(row, def.Fields ?? FieldInference.Infer(row), owner, source, ct);
                    break;
                case "component_picker" when value is JsonArray sections:
                    foreach (var s in sections.OfType<JsonObject>())
                    {
                        if (s["fields"] is not JsonObject sf) continue;
                        var type = Html.Str(s, "type");
                        var cdefs = (type is null ? null : owner?.Component(type)?.Fields) ?? FieldInference.Infer(sf);
                        await ExpandAsync(sf, cdefs, owner, source, ct);
                    }
                    break;
            }
        }
    }

    private static async Task<JsonObject?> ExpandOne(FieldDef def, JsonNode raw, IReferenceSource source, CancellationToken ct)
    {
        if (raw is JsonObject o && o["_ref"] is not null) return null;
        var target = await source.ResolveAsync(def, raw, ct);
        return target is null ? null : ToCard(target);
    }

    public static JsonObject ToCard(RefTarget t)
    {
        var s = ItemSummary.From(t.Fields, t.Type, t.FallbackTitle);
        return new JsonObject
        {
            ["_ref"] = true,
            ["href"] = t.Href,
            ["type"] = t.Type?.Key,
            ["title"] = s.Title,
            ["image"] = s.Image,
            ["image_alt"] = s.ImageAlt,
            ["summary"] = s.Summary,
            ["fields"] = t.Fields.DeepClone(),
        };
    }
}
