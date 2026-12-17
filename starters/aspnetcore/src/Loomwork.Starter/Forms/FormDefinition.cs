using System.Text.Json;
using System.Text.Json.Nodes;

namespace Loomwork.Starter.Forms;

/// <summary>A condition: <c>{ all: [...] }</c>, <c>{ any: [...] }</c> or a leaf <c>{ field, op, value }</c> (spec 053).</summary>
public abstract record Condition
{
    public static Condition? Parse(JsonNode? node)
    {
        if (node is not JsonObject o) return null;
        if (o.ContainsKey("all")) return new AllCondition(List(o["all"]));
        if (o.ContainsKey("any")) return new AnyCondition(List(o["any"]));
        return new LeafCondition((string?)o["field"] ?? "", (string?)o["op"] ?? "", o["value"]?.DeepClone(), o.ContainsKey("value"));
    }

    private static IReadOnlyList<Condition> List(JsonNode? n) =>
        n is JsonArray a ? a.Select(Parse).OfType<Condition>().ToList() : [];
}

public sealed record AllCondition(IReadOnlyList<Condition> Items) : Condition;
public sealed record AnyCondition(IReadOnlyList<Condition> Items) : Condition;

/// <summary>A leaf. <see cref="HasValue"/> is false when the JSON had no "value" (JavaScript undefined).</summary>
public sealed record LeafCondition(string Field, string Op, JsonNode? Value = null, bool HasValue = true) : Condition;

public sealed record FormOption(string Value, string Label, double? Score = null);

public sealed record FormValidation
{
    public double? Min { get; init; }
    public double? Max { get; init; }
    public double? MinLength { get; init; }
    public double? MaxLength { get; init; }
    public string? Pattern { get; init; }
    public double? MinChoices { get; init; }
    public double? MaxChoices { get; init; }
}

public sealed record FormField
{
    public required string Key { get; init; }
    public required string Type { get; init; }
    public string? Label { get; init; }
    public string? Help { get; init; }
    public string? Placeholder { get; init; }
    public bool Required { get; init; }
    public JsonNode? Default { get; init; }
    public IReadOnlyList<FormOption>? Options { get; init; }
    public FormValidation? Validation { get; init; }
    public Condition? ShowIf { get; init; }
    public double? Min { get; init; }
    public double? Max { get; init; }
    public string? MinLabel { get; init; }
    public string? MaxLabel { get; init; }
    public IReadOnlyList<string>? Accept { get; init; }
    public string? Source { get; init; }
    /// <summary><c>score: "value"</c>: the numeric answer counts towards $score.</summary>
    public bool ScoreValue { get; init; }
    public string? Formula { get; init; }
    public double? Decimals { get; init; }
    public IReadOnlyList<string>? Parts { get; init; }
    public string? Width { get; init; }
    public bool AdminOnly { get; init; }
    public string? Text { get; init; }
}

public sealed record JumpRule(Condition When, string Goto);

public sealed record FormStep(string Id, IReadOnlyList<string> Fields, IReadOnlyList<JumpRule>? Next = null, string? Title = null, string? Description = null);

public sealed record EndingDef(string Id, string? Title = null, string? Message = null, string? RedirectUrl = null, Condition? When = null);

/// <summary>A form definition (FormDefinition JSON, spec 053).</summary>
public sealed record FormDef
{
    /// <summary>"single" or "steps" (or null, which behaves like "steps").</summary>
    public string? Layout { get; init; }
    public IReadOnlyList<FormField> Fields { get; init; } = [];
    public IReadOnlyList<FormStep>? Steps { get; init; }
    public IReadOnlyList<EndingDef>? Endings { get; init; }

    public FormField? Field(string key) => Fields.FirstOrDefault(f => f.Key == key);

    public static FormDef Parse(JsonElement e) => Parse(JsonNode.Parse(e.GetRawText()));

    public static FormDef Parse(string json) => Parse(JsonNode.Parse(json));

    public static FormDef Parse(JsonNode? node)
    {
        if (node is not JsonObject o) return new FormDef();
        return new FormDef
        {
            Layout = (string?)o["layout"],
            Fields = (o["fields"] as JsonArray ?? []).OfType<JsonObject>().Select(ParseField).ToList(),
            Steps = o["steps"] is JsonArray steps
                ? steps.OfType<JsonObject>().Select(s => new FormStep(
                    (string?)s["id"] ?? "",
                    Strings(s["fields"]) ?? [],
                    s["next"] is JsonArray next
                        ? next.OfType<JsonObject>().Select(r => Condition.Parse(r["when"]) is { } when ? new JumpRule(when, (string?)r["goto"] ?? "") : null)
                            .OfType<JumpRule>().ToList()
                        : null,
                    Str(s["title"]),
                    Str(s["description"]))).ToList()
                : null,
            Endings = o["endings"] is JsonArray endings
                ? endings.OfType<JsonObject>().Select(e => new EndingDef(
                    (string?)e["id"] ?? "", Str(e["title"]), Str(e["message"]), Str(e["redirect_url"]), Condition.Parse(e["when"]))).ToList()
                : null,
        };
    }

    private static FormField ParseField(JsonObject f)
    {
        var v = f["validation"] as JsonObject;
        return new FormField
        {
            Key = (string?)f["key"] ?? "",
            Type = (string?)f["type"] ?? "short_text",
            Label = Str(f["label"]),
            Help = Str(f["help"]),
            Placeholder = Str(f["placeholder"]),
            Required = f["required"] is JsonValue r && Js.IsBool(r, out var req) && req,
            Default = f["default"]?.DeepClone(),
            Options = f["options"] is JsonArray opts
                ? opts.OfType<JsonObject>().Select(x => new FormOption(
                    Js.String(x["value"], ""), Str(x["label"]) ?? Js.String(x["value"], ""), Number(x["score"]))).ToList()
                : null,
            Validation = v is null ? null : new FormValidation
            {
                Min = Number(v["min"]), Max = Number(v["max"]), MinLength = Number(v["min_length"]), MaxLength = Number(v["max_length"]),
                Pattern = Str(v["pattern"]), MinChoices = Number(v["min_choices"]), MaxChoices = Number(v["max_choices"]),
            },
            ShowIf = Condition.Parse(f["show_if"]),
            Min = Number(f["min"]),
            Max = Number(f["max"]),
            MinLabel = Str(f["labels"]?["min"]),
            MaxLabel = Str(f["labels"]?["max"]),
            Accept = Strings(f["accept"]),
            Source = Str(f["source"]),
            ScoreValue = Str(f["score"]) == "value",
            Formula = Str(f["formula"]),
            Decimals = Number(f["decimals"]),
            Parts = Strings(f["parts"]),
            Width = Str(f["width"]),
            AdminOnly = f["admin_only"] is JsonValue a && Js.IsBool(a, out var ao) && ao,
            Text = Str(f["text"]),
        };
    }

    private static string? Str(JsonNode? n) => Js.IsString(n, out var s) ? s : null;
    private static double? Number(JsonNode? n) => Js.IsNumber(n, out var d) ? d : null;
    private static IReadOnlyList<string>? Strings(JsonNode? n) =>
        n is JsonArray a ? a.Select(x => Js.IsString(x, out var s) ? s : null).OfType<string>().ToList() : null;
}
