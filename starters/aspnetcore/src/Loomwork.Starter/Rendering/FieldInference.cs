using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Rendering;

/// <summary>Field definitions guessed from values, for content whose schema isn't available.</summary>
public static partial class FieldInference
{
    public static IReadOnlyList<FieldDef> Infer(JsonObject fields) =>
        fields.Where(kv => kv.Value is not null).Select(kv => InferOne(kv.Key, kv.Value!)).ToList();

    private static FieldDef InferOne(string key, JsonNode value)
    {
        var name = Html.Humanize(key);
        switch (value)
        {
            case JsonValue v when v.GetValueKind() is JsonValueKind.True or JsonValueKind.False:
                return new FieldDef(key, name, "boolean");
            case JsonValue v when v.GetValueKind() == JsonValueKind.Number:
                return new FieldDef(key, name, "number");
            case JsonValue v:
                var s = v.ToString();
                if (Html.IsImageUrl(s) && s.Contains("://")) return new FieldDef(key, name, "media");
                if (s.StartsWith("/v2/pages/")) return new FieldDef(key, name, "reference", ReferenceType: "page");
                if (s.Contains('<') && s.Contains('>')) return new FieldDef(key, name, "wysiwyg");
                if (IsoDate().IsMatch(s)) return new FieldDef(key, name, "date");
                return new FieldDef(key, name, s.Length > 120 || s.Contains('\n') ? "long_text" : "short_text");
            case JsonArray a:
                var first = a.FirstOrDefault(x => x is not null);
                if (first is JsonObject fo && fo["type"] is JsonValue && fo["fields"] is JsonObject)
                    return new FieldDef(key, name, "component_picker");
                if (first is JsonObject ro && (ro["_ref"] is not null || (ro["slug"] is not null && ro["fields"] is JsonObject)))
                    return new FieldDef(key, name, "reference", Multiple: true);
                if (first is JsonObject so) return new FieldDef(key, name, "repeater", Fields: Infer(so));
                if (first is JsonValue fv && fv.GetValueKind() == JsonValueKind.Number)
                    return new FieldDef(key, name, "reference", Multiple: true);
                if (first is JsonValue sv && sv.ToString() is var str)
                {
                    if (Html.IsImageUrl(str) && str.Contains("://")) return new FieldDef(key, name, "media", Multiple: true);
                    if (str.StartsWith("/v2/pages/")) return new FieldDef(key, name, "reference", Multiple: true, ReferenceType: "page");
                }
                return new FieldDef(key, name, "short_text", Multiple: true);
            case JsonObject o when o["_ref"] is not null || (o["slug"] is not null && o["fields"] is JsonObject):
                return new FieldDef(key, name, "reference");
            case JsonObject o:
                return new FieldDef(key, name, "component", Fields: Infer(o));
            default:
                return new FieldDef(key, name, "short_text");
        }
    }

    [GeneratedRegex(@"^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$")] private static partial Regex IsoDate();
}
