using System.Text.Json.Nodes;
using Loomwork.Starter.Forms;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Mirrors packages/forms/tests/engine.test.ts and extras.test.ts case by case, so the C# engine behaves like the
/// TypeScript one the API validates with. (validateDefinition and renderTemplate are not ported: sites don't need them.)
/// </summary>
public sealed class FormEngineTests
{
    internal static JsonObject A(string json) => JsonNode.Parse(json)!.AsObject();
    internal static Dictionary<string, string> H(params (string K, string V)[] pairs) => pairs.ToDictionary(p => p.K, p => p.V);

    /// <summary>Order-insensitive JSON equality (like toEqual).</summary>
    internal static void Same(string expectedJson, JsonNode? actual) =>
        Assert.Equal(Canon(JsonNode.Parse(expectedJson)), Canon(actual));

    internal static string Canon(JsonNode? n) => n switch
    {
        null => "undefined",
        JsonObject o => "{" + string.Join(",", o.OrderBy(kv => kv.Key, StringComparer.Ordinal).Select(kv => $"\"{kv.Key}\":{Canon(kv.Value)}")) + "}",
        JsonArray a => "[" + string.Join(",", a.Select(Canon)) + "]",
        _ => Js.IsNumber(n, out var d) ? Js.NumberToString(d) : n.ToJsonString(),
    };

    internal static readonly FormDef Catering = FormDef.Parse("""
    {
      "version": 1,
      "layout": "steps",
      "fields": [
        { "key": "name", "type": "short_text", "label": "Your name", "required": true },
        { "key": "email", "type": "email", "label": "Email", "required": true },
        { "key": "topic", "type": "single_choice", "label": "Topic", "required": true,
          "options": [ { "value": "catering", "label": "Catering", "score": 10 }, { "value": "other", "label": "Something else" } ] },
        { "key": "guests", "type": "number", "label": "Guests", "required": true, "validation": { "min": 1, "max": 500 },
          "show_if": { "all": [ { "field": "topic", "op": "eq", "value": "catering" } ] } },
        { "key": "details", "type": "long_text", "label": "Details" },
        { "key": "utm_source", "type": "hidden", "source": "query" }
      ],
      "steps": [
        { "id": "who", "fields": ["name", "email"] },
        { "id": "what", "fields": ["topic", "guests"],
          "next": [ { "when": { "all": [ { "field": "topic", "op": "eq", "value": "other" } ] }, "goto": "end-general" } ] },
        { "id": "more", "fields": ["details"] }
      ],
      "endings": [
        { "id": "end-catering", "title": "Thanks", "message": "Events team replies soon.",
          "when": { "all": [ { "field": "topic", "op": "eq", "value": "catering" } ] } },
        { "id": "end-general", "title": "Thanks", "message": "We will be in touch." }
      ]
    }
    """);

    // ---------------------------------------------------------------- evaluate

    public static TheoryData<string, bool> Leaves() => new()
    {
        { """{ "field": "a", "op": "eq", "value": "x" }""", true },
        { """{ "field": "a", "op": "neq", "value": "x" }""", false },
        { """{ "field": "n", "op": "eq", "value": "5" }""", true },
        { """{ "field": "a", "op": "in", "value": ["x", "y"] }""", true },
        { """{ "field": "a", "op": "nin", "value": ["x", "y"] }""", false },
        { """{ "field": "n", "op": "gt", "value": 4 }""", true },
        { """{ "field": "n", "op": "gte", "value": 5 }""", true },
        { """{ "field": "n", "op": "lt", "value": 5 }""", false },
        { """{ "field": "n", "op": "lte", "value": 5 }""", true },
        { """{ "field": "a", "op": "gt", "value": 1 }""", false },
        { """{ "field": "list", "op": "contains", "value": "red" }""", true },
        { """{ "field": "list", "op": "eq", "value": "blue" }""", true },
        { """{ "field": "list", "op": "in", "value": ["green", "blue"] }""", true },
        { """{ "field": "list", "op": "not_contains", "value": "red" }""", false },
        { """{ "field": "a", "op": "contains", "value": "X" }""", true },
        { """{ "field": "empty", "op": "empty" }""", true },
        { """{ "field": "missing", "op": "empty" }""", true },
        { """{ "field": "list", "op": "not_empty" }""", true },
        { """{ "field": "yes", "op": "eq", "value": true }""", true },
        { """{ "field": "$score", "op": "gte", "value": 10 }""", true },
        { """{ "field": "$hidden.src", "op": "eq", "value": "ads" }""", true },
    };

    private static readonly EvalContext Ctx = new(A("""{ "a": "x", "n": 5, "list": ["red", "blue"], "empty": "", "yes": true }"""), H(("src", "ads")), 12);

    [Theory]
    [MemberData(nameof(Leaves))]
    public void Evaluates_each_operator(string cond, bool expected) =>
        Assert.Equal(expected, FormEngine.Evaluate(Condition.Parse(JsonNode.Parse(cond))!, Ctx));

    [Fact]
    public void Combines_all_and_any_nested()
    {
        Assert.True(FormEngine.Evaluate(Condition.Parse(JsonNode.Parse("""
            { "all": [ { "field": "a", "op": "eq", "value": "x" },
                       { "any": [ { "field": "n", "op": "gt", "value": 10 }, { "field": "yes", "op": "eq", "value": true } ] } ] }
            """))!, Ctx));
        Assert.False(FormEngine.Evaluate(new AnyCondition([]), Ctx));
        Assert.True(FormEngine.Evaluate(new AllCondition([]), Ctx));
    }

    // ---------------------------------------------------------------- steps and paths

    [Fact]
    public void Uses_explicit_steps_one_step_for_single_layout_and_one_field_per_step_otherwise()
    {
        Assert.Equal(["who", "what", "more"], FormEngine.StepsFor(Catering).Select(s => s.Id));
        var single = FormEngine.StepsFor(Catering with { Layout = "single" });
        Assert.Equal("all", Assert.Single(single).Id);
        Assert.Equal(["name", "email", "topic", "guests", "details"], single[0].Fields);
        Assert.Equal(["name", "email", "topic", "guests", "details"], FormEngine.StepsFor(Catering with { Steps = null }).Select(s => s.Id));
    }

    [Fact]
    public void Follows_jump_rules_to_an_ending_otherwise_continues()
    {
        Assert.Equal(StepResult.End("end-general"), FormEngine.NextStep(Catering, "what", A("""{ "topic": "other" }""")));
        Assert.Equal(StepResult.Step("more"), FormEngine.NextStep(Catering, "what", A("""{ "topic": "catering", "guests": 20 }""")));
        Assert.Equal(StepResult.End(), FormEngine.NextStep(Catering, "more", A("{}")));
        var p1 = FormEngine.PathFor(Catering, A("""{ "topic": "other" }"""));
        Assert.Equal(["who", "what"], p1.Steps);
        Assert.Equal("end-general", p1.Ending);
        var p2 = FormEngine.PathFor(Catering, A("""{ "topic": "catering" }"""));
        Assert.Equal(["who", "what", "more"], p2.Steps);
        Assert.Null(p2.Ending);
    }

    [Fact]
    public void Skips_steps_whose_fields_are_all_hidden()
    {
        var def = FormDef.Parse("""
        { "fields": [
            { "key": "a", "type": "yes_no", "label": "A" },
            { "key": "b", "type": "short_text", "label": "B", "show_if": { "all": [ { "field": "a", "op": "eq", "value": true } ] } },
            { "key": "c", "type": "short_text", "label": "C" } ] }
        """);
        Assert.Equal(["a", "c"], FormEngine.PathFor(def, A("""{ "a": false }""")).Steps);
        Assert.Equal(StepResult.Step("c"), FormEngine.NextStep(def, "a", A("""{ "a": false }""")));
    }

    [Fact]
    public void Never_repeats_a_step_when_a_jump_loops_back()
    {
        var def = FormDef.Parse("""
        { "fields": [ { "key": "a", "type": "short_text", "label": "A" }, { "key": "b", "type": "short_text", "label": "B" } ],
          "steps": [ { "id": "s1", "fields": ["a"] }, { "id": "s2", "fields": ["b"], "next": [ { "when": { "all": [] }, "goto": "s1" } ] } ] }
        """);
        Assert.Equal(["s1", "s2"], FormEngine.PathFor(def, A("{}")).Steps);
    }

    // ---------------------------------------------------------------- visibility and cleaning

    [Fact]
    public void Drops_answers_to_hidden_unknown_and_display_only_fields_and_fields_off_the_path()
    {
        var answers = A("""{ "name": " Ada ", "email": "ada@example.com", "topic": "other", "guests": 40, "details": "x", "extra": "y" }""");
        Assert.Equal(["name", "email", "topic", "utm_source"], FormEngine.VisibleFields(Catering, answers).Select(f => f.Key));
        Same("""{ "name": "Ada", "email": "ada@example.com", "topic": "other" }""", FormEngine.CleanAnswers(Catering, answers));
    }

    [Fact]
    public void Cascades_a_field_shown_by_a_hidden_field_is_hidden_too()
    {
        var def = FormDef.Parse("""
        { "layout": "single", "fields": [
            { "key": "a", "type": "yes_no", "label": "A" },
            { "key": "b", "type": "short_text", "label": "B", "show_if": { "all": [ { "field": "a", "op": "eq", "value": true } ] } },
            { "key": "c", "type": "short_text", "label": "C", "show_if": { "all": [ { "field": "b", "op": "not_empty" } ] } } ] }
        """);
        Assert.Equal(["a"], FormEngine.VisibleFields(def, A("""{ "a": false, "b": "stale", "c": "x" }""")).Select(f => f.Key));
    }

    [Fact]
    public void Coerces_types_and_fills_hidden_fields_from_the_hidden_map_or_default()
    {
        var def = FormDef.Parse("""
        { "layout": "single", "fields": [
            { "key": "n", "type": "number", "label": "N" },
            { "key": "r", "type": "rating", "label": "R" },
            { "key": "ok", "type": "yes_no", "label": "OK" },
            { "key": "c", "type": "consent", "label": "C" },
            { "key": "m", "type": "multi_choice", "label": "M", "options": [ { "value": "a", "label": "A" }, { "value": "b", "label": "B" } ] },
            { "key": "src", "type": "hidden", "source": "query" },
            { "key": "plan", "type": "hidden", "default": "free" },
            { "key": "blank", "type": "short_text", "label": "Blank" } ] }
        """);
        Same("""{ "n": 42.5, "r": 4, "ok": true, "c": true, "m": ["a"], "src": "newsletter", "plan": "free" }""",
            FormEngine.CleanAnswers(def, A("""{ "n": "42.5", "r": "4", "ok": "yes", "c": "true", "m": "a", "blank": "   " }"""), H(("src", "newsletter"))));
    }

    // ---------------------------------------------------------------- validateAnswers

    private const string Good = """{ "name": "Ada", "email": "ada@example.com", "topic": "catering", "guests": 20 }""";

    [Fact]
    public void Accepts_a_complete_submission_and_returns_cleaned_answers()
    {
        var r = FormEngine.ValidateAnswers(Catering, A(Good));
        Assert.True(r.Ok);
        Same(Good, r.Answers);
    }

    [Fact]
    public void Requires_visible_required_fields_only()
    {
        Assert.True(FormEngine.ValidateAnswers(Catering, A("""{ "name": "Ada", "email": "ada@example.com", "topic": "other" }""")).Ok);
        var r = FormEngine.ValidateAnswers(Catering, A("""{ "name": "", "email": "ada@example.com", "topic": "catering" }"""));
        Assert.False(r.Ok);
        Assert.Equal(["guests", "name"], r.Errors.Keys.Order());
    }

    [Fact]
    public void Checks_formats_ranges_options_and_patterns()
    {
        var def = FormDef.Parse("""
        { "layout": "single", "fields": [
            { "key": "email", "type": "email", "label": "E" },
            { "key": "url", "type": "url", "label": "U" },
            { "key": "phone", "type": "phone", "label": "P" },
            { "key": "n", "type": "number", "label": "N", "validation": { "min": 1, "max": 10 } },
            { "key": "t", "type": "short_text", "label": "T", "validation": { "min_length": 3, "pattern": "^[A-Z]+$" } },
            { "key": "pick", "type": "dropdown", "label": "D", "options": [ { "value": "a", "label": "A" } ] },
            { "key": "m", "type": "multi_choice", "label": "M", "options": [ { "value": "a", "label": "A" }, { "value": "b", "label": "B" } ], "validation": { "max_choices": 1 } },
            { "key": "nps", "type": "nps", "label": "NPS" },
            { "key": "r", "type": "rating", "label": "R", "max": 5 },
            { "key": "d", "type": "date", "label": "D" },
            { "key": "tm", "type": "time", "label": "T" },
            { "key": "c", "type": "consent", "label": "C", "required": true } ] }
        """);
        var r = FormEngine.ValidateAnswers(def, A("""
            { "email": "nope", "url": "javascript:alert(1)", "phone": "call me", "n": 11, "t": "ab", "pick": "z", "m": ["a", "b"],
              "nps": 11, "r": 0, "d": "2026-02-30", "tm": "25:00", "c": false }
            """));
        Assert.Equal(new[] { "c", "d", "email", "m", "n", "nps", "phone", "pick", "r", "t", "tm", "url" }.Order(StringComparer.Ordinal),
            r.Errors.Keys.Order(StringComparer.Ordinal));
        var ok = FormEngine.ValidateAnswers(def, A("""
            { "email": "a@b.co", "url": "https://x.test", "phone": "+1 (240) 555-0100", "n": 10, "t": "ABC", "pick": "a", "m": ["b"],
              "nps": 0, "r": 5, "d": "2026-02-28", "tm": "09:30", "c": true }
            """));
        Assert.Empty(ok.Errors);
    }

    [Fact]
    public void Uses_the_same_messages_as_the_typescript_engine()
    {
        var def = FormDef.Parse("""
        { "layout": "single", "fields": [
            { "key": "email", "type": "email", "label": "E" },
            { "key": "url", "type": "url", "label": "U" },
            { "key": "phone", "type": "phone", "label": "P" },
            { "key": "n", "type": "number", "label": "N", "validation": { "min": 1, "max": 10 } },
            { "key": "lo", "type": "number", "label": "Lo", "validation": { "min": 1.5 } },
            { "key": "word", "type": "number", "label": "W" },
            { "key": "t", "type": "short_text", "label": "T", "validation": { "min_length": 3 } },
            { "key": "p", "type": "short_text", "label": "P", "validation": { "pattern": "^[A-Z]+$" } },
            { "key": "long", "type": "short_text", "label": "L", "validation": { "max_length": 4 } },
            { "key": "pick", "type": "dropdown", "label": "D", "options": [ { "value": "a", "label": "A" } ] },
            { "key": "m", "type": "multi_choice", "label": "M", "options": [ { "value": "a", "label": "A" }, { "value": "b", "label": "B" } ], "validation": { "max_choices": 1 } },
            { "key": "m2", "type": "multi_choice", "label": "M2", "options": [ { "value": "a", "label": "A" }, { "value": "b", "label": "B" } ], "validation": { "min_choices": 2 } },
            { "key": "m3", "type": "multi_choice", "label": "M3", "options": [ { "value": "a", "label": "A" } ] },
            { "key": "d", "type": "date", "label": "D" },
            { "key": "tm", "type": "time", "label": "T" },
            { "key": "c", "type": "consent", "label": "C", "required": true },
            { "key": "req", "type": "short_text", "label": "R", "required": true },
            { "key": "who", "type": "name", "label": "Name", "required": true },
            { "key": "where", "type": "address", "label": "Address", "required": true } ] }
        """);
        var r = FormEngine.ValidateAnswers(def, A("""
            { "email": "nope", "url": "ftp://x", "phone": "call me", "n": 11, "lo": 1, "word": "many", "t": "ab", "p": "abc", "long": "12345",
              "pick": "z", "m": ["a", "b"], "m2": ["a"], "m3": ["q"], "d": "2026-02-30", "tm": "25:00", "c": false,
              "who": { "first": "Ada" }, "where": { "line1": "1 Main St" } }
            """));
        var expected = new Dictionary<string, string>
        {
            ["email"] = "Please enter a valid email address",
            ["url"] = "Please enter a web address starting with http:// or https://",
            ["phone"] = "Please enter a valid phone number",
            ["n"] = "Must be at most 10",
            ["lo"] = "Must be at least 1.5",
            ["word"] = "Please enter a number",
            ["t"] = "Must be at least 3 characters",
            ["p"] = "Please match the requested format",
            ["long"] = "Must be at most 4 characters",
            ["pick"] = "Please choose one of the options",
            ["m"] = "Choose at most 1",
            ["m2"] = "Choose at least 2",
            ["m3"] = "Please choose from the options",
            ["d"] = "Please enter a valid date",
            ["tm"] = "Please enter a valid time",
            ["c"] = "Tick the box to continue",
            ["req"] = "This field is required",
            ["who"] = "Please enter a first and last name",
            ["where"] = "Please complete the address",
        };
        Assert.Equal(expected.OrderBy(kv => kv.Key), r.Errors.OrderBy(kv => kv.Key));
    }

    [Fact]
    public void Limits_text_length_by_default()
    {
        var def = FormDef.Parse("""{ "layout": "single", "fields": [ { "key": "s", "type": "short_text", "label": "S" } ] }""");
        Assert.False(FormEngine.ValidateAnswers(def, new JsonObject { ["s"] = new string('x', 501) }).Ok);
        Assert.True(FormEngine.ValidateAnswers(def, new JsonObject { ["s"] = new string('x', 500) }).Ok);
    }

    // ---------------------------------------------------------------- score and endings

    [Fact]
    public void Sums_option_scores_and_numeric_fields_marked_as_score()
    {
        var def = FormDef.Parse("""
        { "layout": "single", "fields": [
            { "key": "a", "type": "single_choice", "label": "A", "options": [ { "value": "x", "label": "X", "score": 3 } ] },
            { "key": "b", "type": "multi_choice", "label": "B", "options": [ { "value": "p", "label": "P", "score": 2 }, { "value": "q", "label": "Q", "score": 5 } ] },
            { "key": "c", "type": "rating", "label": "C", "score": "value" } ] }
        """);
        Assert.Equal(14, FormEngine.Score(def, A("""{ "a": "x", "b": ["p", "q"], "c": "4" }""")));
    }

    [Fact]
    public void Picks_the_jump_ending_then_the_first_matching_conditional_ending_then_a_catch_all()
    {
        Assert.Equal("end-general", FormEngine.EndingFor(Catering, A("""{ "topic": "other" }""")).Id);
        Assert.Equal("end-catering", FormEngine.EndingFor(Catering, A("""{ "topic": "catering", "guests": 3 }""")).Id);
        Assert.Equal(new EndingDef("default", "Thank you", "Your response has been received."), FormEngine.EndingFor(Catering with { Endings = null }, A("{}")));
    }

    [Fact]
    public void Can_branch_endings_on_score()
    {
        var def = FormDef.Parse("""
        { "layout": "single", "fields": [ { "key": "nps", "type": "nps", "label": "NPS", "score": "value" } ],
          "endings": [ { "id": "promoter", "when": { "all": [ { "field": "$score", "op": "gte", "value": 9 } ] } }, { "id": "other" } ] }
        """);
        Assert.Equal("promoter", FormEngine.EndingFor(def, A("""{ "nps": 10 }""")).Id);
        Assert.Equal("other", FormEngine.EndingFor(def, A("""{ "nps": 3 }""")).Id);
    }

    // ---------------------------------------------------------------- extras: calculation, name/address, steps, admin-only, meta

    [Fact]
    public void Fills_calculation_fields_in_cleaned_answers()
    {
        var def = FormDef.Parse("""
        { "layout": "single", "fields": [
            { "key": "guests", "type": "number", "label": "Guests" },
            { "key": "total", "type": "calculation", "label": "Estimate", "formula": "{guests} * 45", "decimals": 0 } ] }
        """);
        Same("""{ "guests": 12, "total": 540 }""", FormEngine.CleanAnswers(def, A("""{ "guests": "12", "total": 1 }""")));
    }

    [Fact]
    public void Requires_first_and_last_name_and_every_asked_address_part_except_line_2()
    {
        var def = FormDef.Parse("""
        { "layout": "single", "fields": [
            { "key": "who", "type": "name", "label": "Name", "required": true },
            { "key": "where", "type": "address", "label": "Address", "required": true, "parts": ["line1", "line2", "city", "postal_code"] } ] }
        """);
        var r = FormEngine.ValidateAnswers(def, A("""{ "who": { "first": "Ada" }, "where": { "line1": "1 Main St", "city": "Annapolis" } }"""));
        Assert.Equal(["where", "who"], r.Errors.Keys.Order());
        var ok = FormEngine.ValidateAnswers(def, A("""
            { "who": { "first": "Ada", "last": "Lovelace", "junk": "x" }, "where": { "line1": "1 Main St", "city": "Annapolis", "postal_code": "21401" } }
            """));
        Assert.True(ok.Ok);
        Same("""{ "first": "Ada", "last": "Lovelace" }""", ok.Answers["who"]);
    }

    private static readonly FormDef AdminOnly = FormDef.Parse("""
    { "fields": [
        { "key": "a", "type": "short_text", "label": "A", "required": true },
        { "key": "b", "type": "short_text", "label": "B", "required": true },
        { "key": "internal", "type": "long_text", "label": "Internal notes", "admin_only": true, "required": true } ] }
    """);

    [Fact]
    public void Validate_step_checks_only_the_fields_of_the_given_step()
    {
        Assert.Equal(new Dictionary<string, string> { ["a"] = "This field is required" }, FormEngine.ValidateStep(AdminOnly, "a", A("{}")));
        Assert.Empty(FormEngine.ValidateStep(AdminOnly, "a", A("""{ "a": "x" }""")));
    }

    [Fact]
    public void Never_asks_for_or_keeps_admin_only_fields()
    {
        Assert.Equal(["a", "b"], FormEngine.StepsFor(AdminOnly).Select(s => s.Id));
        var r = FormEngine.ValidateAnswers(AdminOnly, A("""{ "a": "x", "b": "y", "internal": "z" }"""));
        Assert.True(r.Ok);
        Same("""{ "a": "x", "b": "y" }""", r.Answers);
    }

    [Fact]
    public void Reads_meta_values_for_pipeline_conditions()
    {
        var ctx = new EvalContext(A("{}"), Meta: H(("utm_source", "ads")));
        Assert.True(FormEngine.Evaluate(new LeafCondition("$meta.utm_source", "eq", "ads"), ctx));
    }

    // ---------------------------------------------------------------- C#-specific: JavaScript value rules

    [Theory]
    [InlineData("5", 5d)]
    [InlineData(" 42.5 ", 42.5)]
    [InlineData("1e3", 1000d)]
    [InlineData("0x10", 16d)]
    [InlineData("", 0d)]
    [InlineData("abc", double.NaN)]
    [InlineData("1,000", double.NaN)]
    [InlineData("-Infinity", double.NegativeInfinity)]
    public void Parses_numbers_like_javascript(string s, double expected) => Assert.Equal(expected, Js.Number(s));

    [Theory]
    [InlineData(5d, "5")]
    [InlineData(42.5, "42.5")]
    [InlineData(-0d, "0")]
    [InlineData(1e21, "1e+21")]
    [InlineData(1e-7, "1e-7")]
    [InlineData(123456789012345680000d, "123456789012345680000")]
    public void Formats_numbers_like_javascript(double d, string expected) => Assert.Equal(expected, Js.NumberToString(d));

    [Fact]
    public void Rounds_halves_up_like_math_round()
    {
        Assert.Equal(3, Js.Round(2.5));
        Assert.Equal(-2, Js.Round(-2.5));
    }

    [Fact]
    public void Compares_missing_values_as_undefined_and_null_values_as_null()
    {
        var ctx = new EvalContext(A("{}"));
        Assert.False(FormEngine.Evaluate(Condition.Parse(JsonNode.Parse("""{ "field": "x", "op": "eq", "value": null }"""))!, ctx));
        Assert.True(FormEngine.Evaluate(Condition.Parse(JsonNode.Parse("""{ "field": "x", "op": "eq" }"""))!, ctx));
        Assert.False(FormEngine.Evaluate(Condition.Parse(JsonNode.Parse("""{ "field": "x", "op": "like", "value": 1 }"""))!, ctx));
    }

    [Fact]
    public void Treats_two_digit_years_as_invalid_dates_like_date_utc()
    {
        var def = FormDef.Parse("""{ "layout": "single", "fields": [ { "key": "d", "type": "date", "label": "D" } ] }""");
        Assert.False(FormEngine.ValidateAnswers(def, A("""{ "d": "0050-01-01" }""")).Ok);
        Assert.True(FormEngine.ValidateAnswers(def, A("""{ "d": "2024-02-29" }""")).Ok);
        Assert.False(FormEngine.ValidateAnswers(def, A("""{ "d": "2023-02-29" }""")).Ok);
    }
}
