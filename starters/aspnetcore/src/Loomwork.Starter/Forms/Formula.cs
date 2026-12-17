using System.Text.Json.Nodes;

namespace Loomwork.Starter.Forms;

/// <summary>
/// Calculation fields: a small, safe arithmetic language parsed by recursive descent (no eval, no reflection).
///   {field}  numbers  + - * /  ( )  min(a, b, ...)  max(...)  round(x, places)  abs(x)  ceil(x)  floor(x)
/// Missing or non-numeric field values count as 0. Division by zero yields null. Port of packages/forms/src/formula.ts.
/// </summary>
public static class Formula
{
    private enum T { Num, Ref, Id, Op }
    private readonly record struct Tok(T Type, string Text, double Number = 0);

    private static readonly Dictionary<string, Func<double[], double>> Funcs = new()
    {
        ["min"] = a => a.Aggregate(double.PositiveInfinity, Math.Min),
        ["max"] = a => a.Aggregate(double.NegativeInfinity, Math.Max),
        ["abs"] = a => a.Length == 0 ? double.NaN : Math.Abs(a[0]),
        ["ceil"] = a => a.Length == 0 ? double.NaN : Math.Ceiling(a[0]),
        ["floor"] = a => a.Length == 0 ? double.NaN : Math.Floor(a[0]),
        ["round"] = a =>
        {
            if (a.Length == 0) return double.NaN;
            var p = a.Length > 1 ? a[1] : 0;
            var f = Math.Pow(10, Math.Max(0, Math.Min(10, Math.Truncate(p))));
            return Js.Round(a[0] * f) / f;
        },
    };

    private static List<Tok> Tokenize(string src)
    {
        var out_ = new List<Tok>();
        var i = 0;
        while (i < src.Length)
        {
            var c = src[i];
            if (char.IsWhiteSpace(c)) { i++; continue; }
            if (c == '{')
            {
                var end = src.IndexOf('}', i);
                if (end < 0) throw new FormatException("Unclosed {");
                out_.Add(new Tok(T.Ref, src[(i + 1)..end].Trim()));
                i = end + 1;
                continue;
            }
            if (c is >= '0' and <= '9')
            {
                var j = i;
                while (j < src.Length && src[j] is >= '0' and <= '9') j++;
                if (j + 1 < src.Length && src[j] == '.' && src[j + 1] is >= '0' and <= '9')
                {
                    j++;
                    while (j < src.Length && src[j] is >= '0' and <= '9') j++;
                }
                out_.Add(new Tok(T.Num, src[i..j], Js.Number(src[i..j])));
                i = j;
                continue;
            }
            if (char.IsAsciiLetter(c))
            {
                var j = i;
                while (j < src.Length && char.IsAsciiLetter(src[j])) j++;
                out_.Add(new Tok(T.Id, src[i..j].ToLowerInvariant()));
                i = j;
                continue;
            }
            if ("+-*/(),".Contains(c)) { out_.Add(new Tok(T.Op, c.ToString())); i++; continue; }
            throw new FormatException($"Unexpected \"{c}\"");
        }
        return out_;
    }

    /// <summary>Field keys a formula refers to.</summary>
    public static IReadOnlyList<string> Refs(string src) => Tokenize(src).Where(t => t.Type == T.Ref).Select(t => t.Text).ToList();

    /// <summary>Parses a formula into a function of the answers; throws <see cref="FormatException"/> when invalid.</summary>
    public static Func<JsonObject, double> Parse(string src)
    {
        var toks = Tokenize(src);
        var p = 0;
        bool IsOp(string v) => p < toks.Count && toks[p].Type == T.Op && toks[p].Text == v;
        void Eat(string v)
        {
            if (!IsOp(v)) throw new FormatException($"Expected \"{v}\"");
            p++;
        }

        Func<JsonObject, double> Expr()
        {
            var left = Term();
            while (IsOp("+") || IsOp("-"))
            {
                var op = toks[p++].Text;
                var right = Term();
                var l = left;
                left = op == "+" ? x => l(x) + right(x) : x => l(x) - right(x);
            }
            return left;
        }
        Func<JsonObject, double> Term()
        {
            var left = Unary();
            while (IsOp("*") || IsOp("/"))
            {
                var op = toks[p++].Text;
                var right = Unary();
                var l = left;
                left = op == "*" ? x => l(x) * right(x) : x => l(x) / right(x);
            }
            return left;
        }
        Func<JsonObject, double> Unary()
        {
            if (IsOp("-")) { p++; var inner = Unary(); return x => -inner(x); }
            return Primary();
        }
        Func<JsonObject, double> Primary()
        {
            if (p >= toks.Count) throw new FormatException("Unexpected end of formula");
            var t = toks[p++];
            switch (t.Type)
            {
                case T.Num:
                    return _ => t.Number;
                case T.Ref:
                    return vals =>
                    {
                        var v = vals[t.Text];
                        double n = v switch
                        {
                            JsonArray a => a.Count,
                            _ when Js.IsNumber(v, out var d) => d,
                            _ when Js.IsString(v, out var s) => Js.Number(s),
                            _ when Js.IsBool(v, out var b) => b ? 1 : 0,
                            _ => 0,
                        };
                        return double.IsFinite(n) ? n : 0;
                    };
                case T.Id:
                    if (!Funcs.TryGetValue(t.Text, out var fn)) throw new FormatException($"Unknown function \"{t.Text}\"");
                    Eat("(");
                    var args = new List<Func<JsonObject, double>>();
                    if (!IsOp(")"))
                    {
                        args.Add(Expr());
                        while (IsOp(",")) { p++; args.Add(Expr()); }
                    }
                    Eat(")");
                    return x => fn(args.Select(a => a(x)).ToArray());
                default:
                    if (t.Text == "(") { var inner = Expr(); Eat(")"); return inner; }
                    throw new FormatException($"Unexpected \"{t.Text}\"");
            }
        }

        var node = Expr();
        if (p != toks.Count) throw new FormatException("Unexpected input after formula");
        return node;
    }

    /// <summary>Evaluates a formula, rounded to <paramref name="decimals"/>; null when invalid or not finite.</summary>
    public static double? Calculate(string src, JsonObject values, double decimals = 2)
    {
        try
        {
            var n = Parse(src)(values);
            if (!double.IsFinite(n)) return null;
            var f = Math.Pow(10, Math.Max(0, Math.Min(10, decimals)));
            return Js.Round(n * f) / f;
        }
        catch (FormatException) { return null; }
    }
}
