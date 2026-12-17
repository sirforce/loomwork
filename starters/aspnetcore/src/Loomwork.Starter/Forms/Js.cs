using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Loomwork.Starter.Forms;

/// <summary>
/// The few JavaScript value rules the form engine depends on (String(x), Number(x), Math.round), so the C# port
/// compares, coerces and formats answers exactly like the TypeScript engine in packages/forms.
/// A null <see cref="JsonNode"/> stands for "undefined" (no answer).
/// </summary>
public static partial class Js
{
    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    public static bool IsString(JsonNode? n, out string s)
    {
        if (n is JsonValue v && v.GetValueKind() == JsonValueKind.String) { s = v.GetValue<string>(); return true; }
        s = "";
        return false;
    }

    public static bool IsNumber(JsonNode? n, out double d)
    {
        if (n is JsonValue v && v.GetValueKind() == JsonValueKind.Number)
        {
            d = double.Parse(v.ToJsonString(), NumberStyles.Float, Inv);
            return true;
        }
        d = double.NaN;
        return false;
    }

    public static bool IsBool(JsonNode? n, out bool b)
    {
        if (n is JsonValue v && v.GetValueKind() is JsonValueKind.True or JsonValueKind.False) { b = v.GetValueKind() == JsonValueKind.True; return true; }
        b = false;
        return false;
    }

    /// <summary>String(x). <paramref name="nullAs"/> is what a null node means: "undefined" (missing) or "null".</summary>
    public static string String(JsonNode? n, string nullAs = "undefined")
    {
        switch (n)
        {
            case null: return nullAs;
            case JsonArray a: return string.Join(',', a.Select(x => x is null ? "" : String(x)));
            case JsonObject: return "[object Object]";
        }
        if (IsString(n, out var s)) return s;
        if (IsNumber(n, out var d)) return NumberToString(d);
        if (IsBool(n, out var b)) return b ? "true" : "false";
        return "null";
    }

    /// <summary>Number(s) for a string: trimmed, empty is 0, decimal, exponent, hex/octal/binary, Infinity; otherwise NaN.</summary>
    public static double Number(string raw)
    {
        var s = raw.Trim();
        if (s.Length == 0) return 0;
        switch (s)
        {
            case "Infinity" or "+Infinity": return double.PositiveInfinity;
            case "-Infinity": return double.NegativeInfinity;
        }
        if (s.Length > 2 && s[0] == '0' && s[1] is 'x' or 'X' or 'o' or 'O' or 'b' or 'B')
        {
            var radix = s[1] is 'x' or 'X' ? 16 : s[1] is 'o' or 'O' ? 8 : 2;
            double total = 0;
            foreach (var c in s[2..])
            {
                var digit = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : 99;
                if (digit >= radix) return double.NaN;
                total = total * radix + digit;
            }
            return total;
        }
        return DecimalLiteral().IsMatch(s) ? double.Parse(s, NumberStyles.Float, Inv) : double.NaN;
    }

    /// <summary>Number(x) for any value: numbers as is, strings parsed, booleans 0/1, arrays by their String form.</summary>
    public static double ToNumber(JsonNode? n)
    {
        if (n is null) return double.NaN;
        if (IsNumber(n, out var d)) return d;
        if (IsString(n, out var s)) return Number(s);
        if (IsBool(n, out var b)) return b ? 1 : 0;
        return n is JsonArray ? Number(String(n)) : double.NaN;
    }

    /// <summary>The JavaScript text of a number: 5, 42.5, 0.30000000000000004, 1e+21.</summary>
    public static string NumberToString(double d)
    {
        if (double.IsNaN(d)) return "NaN";
        if (double.IsPositiveInfinity(d)) return "Infinity";
        if (double.IsNegativeInfinity(d)) return "-Infinity";
        if (d == 0) return "0";
        var abs = Math.Abs(d);
        if (abs >= 1e21 || abs < 1e-6)
        {
            var e = d.ToString("R", Inv);
            var i = e.IndexOf('E');
            if (i < 0) return e;
            var exp = int.Parse(e[(i + 1)..], Inv);
            return $"{e[..i]}e{(exp >= 0 ? "+" : "-")}{Math.Abs(exp)}";
        }
        var r = d.ToString("R", Inv);
        if (!r.Contains('E')) return r;
        // .NET switches to exponent notation earlier than JavaScript for large numbers: expand the shortest digits.
        var mark = r.IndexOf('E');
        var mantissa = r[..mark];
        var exponent = int.Parse(r[(mark + 1)..], Inv);
        var negative = mantissa.StartsWith('-');
        var digits = mantissa.TrimStart('-').Replace(".", "");
        var pointAt = mantissa.TrimStart('-').IndexOf('.') is var dot && dot < 0 ? digits.Length : dot;
        pointAt += exponent;
        var text = pointAt >= digits.Length ? digits + new string('0', pointAt - digits.Length) : digits[..pointAt] + "." + digits[pointAt..];
        return (negative ? "-" : "") + text;
    }

    /// <summary>Math.round: halves round towards +∞.</summary>
    public static double Round(double d) => double.IsFinite(d) ? Math.Floor(d + 0.5) : d;

    public static JsonNode Num(double d) => JsonValue.Create(d);

    [GeneratedRegex(@"^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$")]
    private static partial Regex DecimalLiteral();
}
