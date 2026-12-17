using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Loomwork.Starter.Forms;

/// <summary>What conditions are evaluated against. Answers absent from the object are "undefined".</summary>
public sealed record EvalContext(
    JsonObject Answers,
    IReadOnlyDictionary<string, string>? Hidden = null,
    double Score = 0,
    IReadOnlyDictionary<string, string>? Meta = null);

/// <summary>Where to go after a step: another step, or the end (optionally a specific ending).</summary>
public sealed record StepResult(bool IsEnd, string? Id = null, string? Ending = null)
{
    public static StepResult Step(string id) => new(false, id);
    public static StepResult End(string? ending = null) => new(true, null, ending);
}

public sealed record FormPath(IReadOnlyList<string> Steps, string? Ending);

public sealed record ValidationResult(bool Ok, IReadOnlyDictionary<string, string> Errors, JsonObject Answers);

/// <summary>
/// C# port of the Loomwork form engine (packages/forms/src/engine.ts, spec 053): conditions, coercion, visibility,
/// steps and jumps, validation with the same messages, scoring and endings. The site uses it to render and check
/// each step on the server; the API re-validates every submission with the TypeScript engine.
/// </summary>
public static partial class FormEngine
{
    public static readonly IReadOnlySet<string> DisplayTypes = new HashSet<string> { "statement", "heading", "section" };
    private static readonly HashSet<string> Choice = ["single_choice", "multi_choice", "dropdown"];
    private static readonly Dictionary<string, int> TextLimit = new()
    {
        ["short_text"] = 500, ["long_text"] = 10000, ["email"] = 320, ["phone"] = 40, ["url"] = 2000,
    };
    public static readonly IReadOnlyList<string> NameParts = ["prefix", "first", "middle", "last", "suffix"];
    public static readonly IReadOnlyList<string> AddressParts = ["line1", "line2", "city", "region", "postal_code", "country"];

    public static bool IsDisplay(FormField f) => DisplayTypes.Contains(f.Type);
    public static bool IsInput(FormField f) => !IsDisplay(f);

    // =========================================================================
    // Conditions
    // =========================================================================

    /// <summary>A looked-up value; <c>Missing</c> means undefined (as opposed to a JSON null).</summary>
    private static JsonNode? Lookup(string field, EvalContext ctx)
    {
        if (field == "$score") return Js.Num(ctx.Score);
        if (field.StartsWith("$hidden.", StringComparison.Ordinal))
            return ctx.Hidden is not null && ctx.Hidden.TryGetValue(field[8..], out var h) ? JsonValue.Create(h) : null;
        if (field.StartsWith("$meta.", StringComparison.Ordinal))
            return ctx.Meta is not null && ctx.Meta.TryGetValue(field[6..], out var m) ? JsonValue.Create(m) : null;
        return ctx.Answers[field];
    }

    private static bool IsEmpty(JsonNode? v) => v switch
    {
        null => true,
        JsonArray a => a.Count == 0,
        JsonObject o => o.All(kv => IsEmpty(kv.Value)),
        _ => Js.IsString(v, out var s) && s.Trim().Length == 0,
    };

    /// <summary>The engine's num(): numbers as they are, non-blank strings parsed, anything else NaN.</summary>
    private static double Num(JsonNode? v)
    {
        if (Js.IsNumber(v, out var d)) return d;
        if (Js.IsString(v, out var s) && s.Trim().Length > 0) return Js.Number(s);
        return double.NaN;
    }

    /// <summary>list(): arrays as their items, anything else as a one-item list.</summary>
    private static IEnumerable<JsonNode?> List(JsonNode? v) => v is JsonArray a ? a.AsEnumerable() : new[] { v };

    public static bool Evaluate(Condition cond, EvalContext ctx)
    {
        switch (cond)
        {
            case AllCondition all: return all.Items.All(c => Evaluate(c, ctx));
            case AnyCondition any: return any.Items.Any(c => Evaluate(c, ctx));
        }
        var leaf = (LeafCondition)cond;
        var actual = Lookup(leaf.Field, ctx);
        var expected = leaf.Value;
        // String(expected): a missing value is "undefined", a JSON null is "null".
        var expectedText = leaf.HasValue ? Js.String(expected, "null") : "undefined";
        switch (leaf.Op)
        {
            case "eq":
                return actual is JsonArray arr
                    ? arr.Any(a => Js.String(a, "null") == expectedText)
                    : Js.String(actual) == expectedText;
            case "neq":
                return !Evaluate(leaf with { Op = "eq" }, ctx);
            case "in":
            {
                var expectedItems = (expected is JsonArray ea ? ea.Select(e => Js.String(e, "null")) : [expectedText]).ToList();
                var actualItems = actual is JsonArray aa ? aa.Select(a => Js.String(a, "null")) : [Js.String(actual)];
                return actualItems.Any(expectedItems.Contains);
            }
            case "nin":
                return !Evaluate(leaf with { Op = "in" }, ctx);
            case "gt" or "gte" or "lt" or "lte":
            {
                var a = Num(actual);
                var b = Num(expected);
                if (double.IsNaN(a) || double.IsNaN(b)) return false;
                return leaf.Op switch { "gt" => a > b, "gte" => a >= b, "lt" => a < b, _ => a <= b };
            }
            case "contains":
                if (actual is JsonArray list) return list.Any(a => Js.String(a, "null") == expectedText);
                return Js.IsString(actual, out var text) &&
                       text.ToLowerInvariant().Contains((expected is null ? "" : Js.String(expected)).ToLowerInvariant(), StringComparison.Ordinal);
            case "not_contains":
                return !Evaluate(leaf with { Op = "contains" }, ctx);
            case "empty":
                return IsEmpty(actual);
            case "not_empty":
                return !IsEmpty(actual);
            default:
                return false;
        }
    }

    // =========================================================================
    // Coercion
    // =========================================================================

    private static string Str(JsonNode? v)
    {
        if (Js.IsString(v, out var s)) return s.Trim();
        if (Js.IsNumber(v, out _) || Js.IsBool(v, out _)) return Js.String(v);
        return "";
    }

    private static bool Truthy(JsonNode? v)
    {
        if (Js.IsBool(v, out var b)) return b;
        if (Js.IsString(v, out var s)) return s.Trim().ToLowerInvariant() is "true" or "yes" or "on" or "1";
        return Js.IsNumber(v, out var d) && d == 1;
    }

    private static JsonObject? Parts(JsonNode? v, IReadOnlyList<string> keys)
    {
        if (v is not JsonObject o) return null;
        var out_ = new JsonObject();
        foreach (var k in keys)
        {
            var s = Str(o[k]);
            if (s.Length > 0) out_[k] = s;
        }
        return out_.Count > 0 ? out_ : null;
    }

    /// <summary>One answer in its canonical type, or null when empty (a fresh node, safe to add anywhere).</summary>
    public static JsonNode? Coerce(FormField field, JsonNode? raw)
    {
        if (raw is null) return null;
        switch (field.Type)
        {
            case "number" or "rating" or "nps" or "scale":
            {
                var n = Num(raw);
                if (double.IsNaN(n)) return Js.IsString(raw, out var s) && s.Trim().Length == 0 ? null : raw.DeepClone();
                return Js.Num(field.Type == "number" ? n : Js.Round(n));
            }
            case "yes_no" or "consent":
                if (Js.IsString(raw, out var blank) && blank.Trim().Length == 0) return null;
                return JsonValue.Create(Truthy(raw));
            case "multi_choice":
            {
                var values = new JsonArray();
                foreach (var s in List(raw).Select(Str).Where(s => s.Length > 0)) values.Add(s);
                return values.Count > 0 ? values : null;
            }
            case "name":
                return Parts(raw, NameParts);
            case "address":
                return Parts(raw, AddressParts);
            case "file":
                if (Js.IsString(raw, out var file)) return file.Trim().Length > 0 ? JsonValue.Create(file.Trim()) : null;
                return raw is JsonObject fo && Js.IsString(fo["id"], out _) ? raw.DeepClone() : null;
            default:
            {
                var s = Str(raw);
                return s.Length == 0 ? null : JsonValue.Create(s);
            }
        }
    }

    // =========================================================================
    // Steps, paths and visibility
    // =========================================================================

    public static IReadOnlyList<FormStep> StepsFor(FormDef def)
    {
        var inputs = def.Fields.Where(f => f.Type != "hidden" && f.Type != "calculation" && !f.AdminOnly).ToList();
        if (def.Layout == "single") return [new FormStep("all", inputs.Select(f => f.Key).ToList())];
        if (def.Steps is { Count: > 0 } steps) return steps;
        return inputs.Select(f => new FormStep(f.Key, [f.Key])).ToList();
    }

    /// <summary>
    /// Fields whose show_if passes, evaluated in definition order against answers of fields already shown, so a
    /// field revealed by a now-hidden field is hidden too.
    /// </summary>
    private static HashSet<string> LogicallyVisible(FormDef def, JsonObject answers, IReadOnlyDictionary<string, string>? hidden)
    {
        var shown = new HashSet<string>();
        var known = new JsonObject();
        foreach (var f in def.Fields)
        {
            if (f.AdminOnly) continue;
            var ctx = new EvalContext(known, hidden, ScoreOf(def, known));
            if (f.ShowIf is not null && !Evaluate(f.ShowIf, ctx)) continue;
            shown.Add(f.Key);
            var v = f.Type == "hidden" ? HiddenValue(f, answers, hidden) : Coerce(f, answers[f.Key]);
            if (v is not null) known[f.Key] = v;
        }
        return shown;
    }

    private static JsonNode? HiddenValue(FormField f, JsonObject answers, IReadOnlyDictionary<string, string>? hidden)
    {
        JsonNode? fromHidden = f.Source == "query" && hidden is not null && hidden.TryGetValue(f.Key, out var h) ? JsonValue.Create(h) : null;
        return Coerce(f, fromHidden ?? answers[f.Key] ?? f.Default);
    }

    private static bool StepHasVisible(FormStep step, HashSet<string> shown) => step.Fields.Any(shown.Contains);

    private static FormPath Walk(FormDef def, JsonObject answers, IReadOnlyDictionary<string, string>? hidden, HashSet<string> shown)
    {
        var steps = StepsFor(def);
        var endings = (def.Endings ?? []).Select(e => e.Id).ToHashSet();
        var visited = new List<string>();
        var ctx = new EvalContext(answers, hidden, ScoreOf(def, answers));
        var i = IndexWhere(steps, s => StepHasVisible(s, shown));
        while (i >= 0 && i < steps.Count)
        {
            var step = steps[i];
            if (visited.Contains(step.Id)) break;
            visited.Add(step.Id);
            var rule = step.Next?.FirstOrDefault(r => Evaluate(r.When, ctx));
            var target = i + 1;
            if (rule is not null)
            {
                if (endings.Contains(rule.Goto)) return new FormPath(visited, rule.Goto);
                var j = IndexWhere(steps, s => s.Id == rule.Goto);
                if (j >= 0) target = j;
            }
            while (target < steps.Count && !StepHasVisible(steps[target], shown)) target++;
            i = target;
        }
        return new FormPath(visited, null);
    }

    private static int IndexWhere(IReadOnlyList<FormStep> steps, Func<FormStep, bool> test)
    {
        for (var i = 0; i < steps.Count; i++) if (test(steps[i])) return i;
        return -1;
    }

    /// <summary>The steps a respondent with these answers goes through, and the ending a jump rule sent them to, if any.</summary>
    public static FormPath PathFor(FormDef def, JsonObject answers, IReadOnlyDictionary<string, string>? hidden = null) =>
        Walk(def, answers, hidden, LogicallyVisible(def, answers, hidden));

    /// <summary>Where to go after the given step.</summary>
    public static StepResult NextStep(FormDef def, string currentStepId, JsonObject answers, IReadOnlyDictionary<string, string>? hidden = null)
    {
        var steps = StepsFor(def);
        var shown = LogicallyVisible(def, answers, hidden);
        var i = IndexWhere(steps, s => s.Id == currentStepId);
        if (i < 0) return StepResult.End();
        var ctx = new EvalContext(answers, hidden, ScoreOf(def, answers));
        var rule = steps[i].Next?.FirstOrDefault(r => Evaluate(r.When, ctx));
        var target = i + 1;
        if (rule is not null)
        {
            if ((def.Endings ?? []).Any(e => e.Id == rule.Goto)) return StepResult.End(rule.Goto);
            var j = IndexWhere(steps, s => s.Id == rule.Goto);
            if (j >= 0 && j != i) target = j;
        }
        while (target < steps.Count && !StepHasVisible(steps[target], shown)) target++;
        return target < steps.Count ? StepResult.Step(steps[target].Id) : StepResult.End();
    }

    /// <summary>The first step a respondent sees (the first with a visible field), or null when none is.</summary>
    public static string? FirstStep(FormDef def, JsonObject answers, IReadOnlyDictionary<string, string>? hidden = null) =>
        PathFor(def, answers, hidden).Steps.FirstOrDefault();

    /// <summary>Fields shown to this respondent: on the path and passing their show_if. Hidden fields always count.</summary>
    public static IReadOnlyList<FormField> VisibleFields(FormDef def, JsonObject answers, IReadOnlyDictionary<string, string>? hidden = null)
    {
        var shown = LogicallyVisible(def, answers, hidden);
        var steps = StepsFor(def);
        var onPath = Walk(def, answers, hidden, shown).Steps
            .SelectMany(id => steps.FirstOrDefault(s => s.Id == id)?.Fields ?? []).ToHashSet();
        return def.Fields.Where(f => shown.Contains(f.Key) && (f.Type is "hidden" or "calculation" || onPath.Contains(f.Key))).ToList();
    }

    /// <summary>Answers for visible input fields only, coerced, with hidden and calculated values filled in.</summary>
    public static JsonObject CleanAnswers(FormDef def, JsonObject answers, IReadOnlyDictionary<string, string>? hidden = null)
    {
        var out_ = new JsonObject();
        var visible = VisibleFields(def, answers, hidden);
        foreach (var f in visible)
        {
            if (IsDisplay(f) || f.Type == "calculation") continue;
            var v = f.Type == "hidden" ? HiddenValue(f, answers, hidden) : Coerce(f, answers[f.Key]);
            if (v is not null) out_[f.Key] = v;
        }
        foreach (var f in visible)
        {
            if (f.Type != "calculation" || string.IsNullOrEmpty(f.Formula)) continue;
            if (Formula.Calculate(f.Formula, out_, f.Decimals ?? 2) is { } v) out_[f.Key] = Js.Num(v);
        }
        return out_;
    }

    // =========================================================================
    // Validation
    // =========================================================================

    private static bool ValidDate(string s)
    {
        var m = DateRe().Match(s);
        if (!m.Success) return false;
        var (y, mo, d) = (int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture), int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture),
            int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture));
        // Date.UTC maps years 0-99 to 1900-1999, so the engine rejects them.
        return y >= 100 && mo is >= 1 and <= 12 && d >= 1 && d <= DateTime.DaysInMonth(y, mo);
    }

    private static Regex? SafePattern(string p)
    {
        if (p.Length > 200) return null;
        try { return new Regex(p, RegexOptions.None, TimeSpan.FromMilliseconds(100)); }
        catch (ArgumentException) { return null; }
    }

    private static string N(double d) => Js.NumberToString(d);

    private static string? CheckField(FormField f, JsonNode? v)
    {
        var required = f.Required;
        if (f.Type == "consent")
        {
            if (required && !(Js.IsBool(v, out var yes) && yes)) return "Tick the box to continue";
            return null;
        }
        if (v is null) return required ? "This field is required" : null;
        var val = f.Validation ?? new FormValidation();
        switch (f.Type)
        {
            case "name":
            {
                var p = v as JsonObject;
                if (required && (Str(p?["first"]).Length == 0 || Str(p?["last"]).Length == 0)) return "Please enter a first and last name";
                return null;
            }
            case "address":
            {
                var p = v as JsonObject;
                var asked = (f.Parts ?? AddressParts).Where(k => k != "line2");
                if (required && asked.Any(k => Str(p?[k]).Length == 0)) return "Please complete the address";
                return null;
            }
            case "file":
                return null;
            case "number" or "rating" or "nps" or "scale":
            {
                if (!Js.IsNumber(v, out var n) || double.IsNaN(n)) return "Please enter a number";
                (double? lo, double? hi) = f.Type switch
                {
                    "rating" => ((double?)1, (double?)(f.Max ?? 5)),
                    "nps" => (0, 10),
                    "scale" => (f.Min ?? 1, f.Max ?? 10),
                    _ => (val.Min, val.Max),
                };
                if (lo is { } l && n < l) return $"Must be at least {N(l)}";
                if (hi is { } h && n > h) return $"Must be at most {N(h)}";
                return null;
            }
            case "yes_no":
                return null;
            case "single_choice" or "dropdown":
                return Js.IsString(v, out var chosen) && (f.Options ?? []).Any(o => o.Value == chosen) ? null : "Please choose one of the options";
            case "multi_choice":
            {
                var values = (v as JsonArray ?? []).Select(x => Js.String(x, "null")).ToList();
                if (values.Any(x => !(f.Options ?? []).Any(o => o.Value == x))) return "Please choose from the options";
                if (val.MinChoices is { } min && values.Count < min) return $"Choose at least {N(min)}";
                if (val.MaxChoices is { } max && values.Count > max) return $"Choose at most {N(max)}";
                return null;
            }
            case "date":
                return ValidDate(Js.String(v)) ? null : "Please enter a valid date";
            case "time":
                return TimeRe().IsMatch(Js.String(v)) ? null : "Please enter a valid time";
            default:
            {
                var s = Js.String(v);
                if (f.Type == "email" && !EmailRe().IsMatch(s)) return "Please enter a valid email address";
                if (f.Type == "url" && !UrlRe().IsMatch(s)) return "Please enter a web address starting with http:// or https://";
                if (f.Type == "phone" && !PhoneRe().IsMatch(s)) return "Please enter a valid phone number";
                var maxLen = val.MaxLength ?? (TextLimit.TryGetValue(f.Type, out var limit) ? limit : 1000);
                if (s.Length > maxLen) return $"Must be at most {N(maxLen)} characters";
                if (val.MinLength is { } minLen && s.Length < minLen) return $"Must be at least {N(minLen)} characters";
                if (!string.IsNullOrEmpty(val.Pattern) && SafePattern(val.Pattern) is { } re)
                {
                    try
                    {
                        if (!re.IsMatch(s)) return "Please match the requested format";
                    }
                    catch (RegexMatchTimeoutException) { return "Please match the requested format"; }
                }
                return null;
            }
        }
    }

    /// <summary>Validate answers against the definition. Only visible fields are checked; Answers is the cleaned result.</summary>
    public static ValidationResult ValidateAnswers(FormDef def, JsonObject answers, IReadOnlyDictionary<string, string>? hidden = null)
    {
        var errors = new Dictionary<string, string>();
        foreach (var f in VisibleFields(def, answers, hidden))
        {
            if (IsDisplay(f) || f.Type is "hidden" or "calculation") continue;
            if (CheckField(f, Coerce(f, answers[f.Key])) is { } message) errors[f.Key] = message;
        }
        return new ValidationResult(errors.Count == 0, errors, CleanAnswers(def, answers, hidden));
    }

    /// <summary>Validate only the fields of one step (for step-by-step forms).</summary>
    public static IReadOnlyDictionary<string, string> ValidateStep(FormDef def, string stepId, JsonObject answers, IReadOnlyDictionary<string, string>? hidden = null)
    {
        var errors = new Dictionary<string, string>();
        var step = StepsFor(def).FirstOrDefault(s => s.Id == stepId);
        if (step is null) return errors;
        var shown = VisibleFields(def, answers, hidden).Select(f => f.Key).ToHashSet();
        foreach (var key in step.Fields)
        {
            var f = def.Field(key);
            if (f is null || !shown.Contains(key) || IsDisplay(f) || f.Type is "hidden" or "calculation") continue;
            if (CheckField(f, Coerce(f, answers[key])) is { } message) errors[key] = message;
        }
        return errors;
    }

    // =========================================================================
    // Score and endings
    // =========================================================================

    private static double ScoreOf(FormDef def, JsonObject answers)
    {
        double total = 0;
        foreach (var f in def.Fields)
        {
            var v = answers[f.Key];
            if (v is null) continue;
            if (Choice.Contains(f.Type))
            {
                foreach (var chosen in List(v))
                    total += f.Options?.FirstOrDefault(o => o.Value == Js.String(chosen, "null"))?.Score ?? 0;
            }
            else if (f.ScoreValue)
            {
                var n = Num(v);
                if (!double.IsNaN(n)) total += n;
            }
        }
        return total;
    }

    /// <summary>Sum of chosen options' scores plus numeric answers marked <c>score: "value"</c> (visible answers only).</summary>
    public static double Score(FormDef def, JsonObject answers, IReadOnlyDictionary<string, string>? hidden = null) =>
        ScoreOf(def, CleanAnswers(def, answers, hidden));

    public static readonly EndingDef DefaultEnding = new("default", "Thank you", "Your response has been received.");

    /// <summary>The ending a respondent sees: a jump rule's ending, else the first matching conditional one, else a catch-all.</summary>
    public static EndingDef EndingFor(FormDef def, JsonObject answers, IReadOnlyDictionary<string, string>? hidden = null)
    {
        var endings = def.Endings ?? [];
        var path = PathFor(def, answers, hidden);
        if (path.Ending is not null && endings.FirstOrDefault(x => x.Id == path.Ending) is { } jumped) return jumped;
        var clean = CleanAnswers(def, answers, hidden);
        var ctx = new EvalContext(clean, hidden, ScoreOf(def, clean));
        return endings.FirstOrDefault(e => e.When is not null && Evaluate(e.When, ctx))
               ?? endings.FirstOrDefault(e => e.When is null)
               ?? endings.LastOrDefault()
               ?? DefaultEnding;
    }

    [GeneratedRegex(@"^([0-9]{4})-([0-9]{2})-([0-9]{2})\z")] private static partial Regex DateRe();
    [GeneratedRegex(@"^([01][0-9]|2[0-3]):[0-5][0-9]\z")] private static partial Regex TimeRe();
    [GeneratedRegex(@"^[^\s@]+@[^\s@]+\.[^\s@]{2,}\z")] private static partial Regex EmailRe();
    [GeneratedRegex(@"^\+?[0-9 ().-]{6,25}\z")] private static partial Regex PhoneRe();
    [GeneratedRegex(@"^https?://[^\s]+\z", RegexOptions.IgnoreCase)] private static partial Regex UrlRe();
}
