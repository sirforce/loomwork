using System.Text.Json.Nodes;
using Loomwork.Starter.Forms;

namespace Loomwork.Starter.Tests;

/// <summary>Mirrors the "calculate" cases of packages/forms/tests/extras.test.ts.</summary>
public sealed class FormulaTests
{
    private static JsonObject V(string json) => JsonNode.Parse(json)!.AsObject();

    [Fact]
    public void Evaluates_arithmetic_precedence_functions_and_references()
    {
        Assert.Equal(915, Formula.Calculate("{guests} * 45 + {extras}", V("""{ "guests": 20, "extras": "15" }""")));
        Assert.Equal(10, Formula.Calculate("(1 + 2) * 3 - -1", V("{}")));
        Assert.Equal(3.3, Formula.Calculate("round({a} / 3, 1)", V("""{ "a": 10 }""")));
        Assert.Equal(15, Formula.Calculate("max({a}, {b}, 7) + min(1, 2) + abs(-2) + ceil(1.2) + floor(1.8)", V("""{ "a": 3, "b": 9 }""")));
        Assert.Equal(1, Formula.Calculate("{missing} + 1", V("{}")));
        Assert.Equal(4, Formula.Calculate("{list} * 2", V("""{ "list": ["a", "b"] }""")));
        Assert.Equal(3, Formula.Calculate("10 / 3", V("{}"), 0));
    }

    [Fact]
    public void Returns_null_for_invalid_formulas_and_non_finite_results_never_executing_code()
    {
        Assert.Null(Formula.Calculate("1 / 0", V("{}")));
        Assert.Null(Formula.Calculate("alert(1)", V("{}")));
        Assert.Null(Formula.Calculate("1 +", V("{}")));
        Assert.Null(Formula.Calculate("process.exit()", V("{}")));
        Assert.Equal(["a", "b"], Formula.Refs("{a} + {b} * 2"));
    }

    [Fact]
    public void Handles_edge_cases_like_javascript()
    {
        Assert.Equal(1, Formula.Calculate("{yes} + {blank}", V("""{ "yes": true, "blank": "" }""")));
        Assert.Equal(0, Formula.Calculate("{word}", V("""{ "word": "many" }""")));
        Assert.Null(Formula.Calculate("min()", V("{}")));
        Assert.Equal(3, Formula.Calculate("round(2.5)", V("{}")));
        Assert.Equal(7, Formula.Calculate("abs(-7, 99)", V("{}")));
        Assert.Null(Formula.Calculate("{unclosed", V("{}")));
        Assert.Null(Formula.Calculate("1 2", V("{}")));
    }
}
