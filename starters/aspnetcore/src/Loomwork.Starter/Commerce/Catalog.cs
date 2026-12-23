using System.Globalization;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace Loomwork.Starter.Commerce;

// Types for the public commerce API (spec 057, the fixed contract). Money is always integer minor units.

public sealed record CommerceImage
{
    public string Url { get; init; } = "";
    public string? Alt { get; init; }
    // Size, credit and licence from the media library (spec 063): product detail images carry them when known.
    public int? Width { get; init; }
    public int? Height { get; init; }
    /// <summary>The credit line, e.g. "Photo: Ana Ruiz".</summary>
    public string? Credit { get; init; }
    public string? Creator { get; init; }
    public string? CreatorUrl { get; init; }
    /// <summary>Licence name, e.g. "CC BY 4.0".</summary>
    public string? License { get; init; }
    public string? LicenseUrl { get; init; }
    public string? AcquireLicensePage { get; init; }
}

public sealed record ProductVariant
{
    public string Sku { get; init; } = "";
    public string Title { get; init; } = "";
    public Dictionary<string, string> Options { get; init; } = [];
    /// <summary>Minor units.</summary>
    public long Price { get; init; }
    public long? CompareAtPrice { get; init; }
    public string Currency { get; init; } = "USD";
    public bool InStock { get; init; }
    /// <summary>Present when stock is tracked.</summary>
    public int? Stock { get; init; }
    /// <summary>A URL string or <c>{ url, alt }</c>.</summary>
    public JsonNode? Image { get; init; }

    public string? ImageUrl => Image switch
    {
        JsonValue v when v.TryGetValue(out string? s) => string.IsNullOrEmpty(s) ? null : s,
        JsonObject o => (string?)o["url"] is { Length: > 0 } u ? u : null,
        _ => null,
    };

    /// <summary>The variant's image as a <see cref="CommerceImage"/> (a URL string becomes one with only its URL), or null.</summary>
    public CommerceImage? ImageDetails => Image switch
    {
        JsonValue v when v.TryGetValue(out string? s) => string.IsNullOrEmpty(s) ? null : new CommerceImage { Url = s },
        JsonObject o when (string?)o["url"] is { Length: > 0 } => o.Deserialize<CommerceImage>(CommerceJson.Options),
        _ => null,
    };
}

public sealed record PriceRange(long Min, long Max, string Currency);

public sealed record ProductCategory(string Slug, string Title);

public sealed record RelatedProduct
{
    public string Slug { get; init; } = "";
    public string Title { get; init; } = "";
    public string? Summary { get; init; }
    public IReadOnlyList<CommerceImage> Images { get; init; } = [];
    public PriceRange? PriceRange { get; init; }
}

/// <summary>A product from <c>/v2/commerce/products/</c> (list) or <c>/products/:slug/</c> (adds description, related, seo).</summary>
public sealed record Product
{
    public JsonNode? Id { get; init; }
    public string Slug { get; init; } = "";
    public string Title { get; init; } = "";
    public string? Summary { get; init; }
    public IReadOnlyList<CommerceImage> Images { get; init; } = [];
    public ProductCategory? Category { get; init; }
    public PriceRange? PriceRange { get; init; }
    public IReadOnlyList<ProductVariant> Variants { get; init; } = [];
    /// <summary>Rich text (HTML) from the CMS.</summary>
    public string? Description { get; init; }
    public IReadOnlyList<RelatedProduct> Related { get; init; } = [];
    public JsonObject? Seo { get; init; }
}

public sealed record PageMeta(int Count, int? PreviousPage, int? NextPage);

public sealed record ProductList(IReadOnlyList<Product> Data, PageMeta Meta);

public sealed record CartLine(string Sku, int Quantity);

public sealed record QuoteLine
{
    public string Sku { get; init; } = "";
    public int Quantity { get; init; }
    public long UnitPrice { get; init; }
    public long Total { get; init; }
    public string Title { get; init; } = "";
    public string? VariantTitle { get; init; }
    public string? Image { get; init; }
    public string? ProductSlug { get; init; }
}

public sealed record QuoteProblem
{
    public string Sku { get; init; } = "";
    public string Code { get; init; } = "";
    public string? Message { get; init; }
    public int? Available { get; init; }
}

public sealed record Quote
{
    public string? Currency { get; init; }
    public long Subtotal { get; init; }
    public IReadOnlyList<QuoteLine> Lines { get; init; } = [];
    public IReadOnlyList<QuoteProblem> Problems { get; init; } = [];
    public IReadOnlyList<string> Providers { get; init; } = [];
    public bool TestMode { get; init; }
}

/// <summary>JSON settings for the commerce API (snake_case) and JSON safe to put inside a script element.</summary>
public static class CommerceJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    /// <summary>JSON for a <c>&lt;script type="application/…json"&gt;</c>: &lt;, &gt;, &amp; and line separators escaped.</summary>
    public static string ScriptText(JsonNode? node) =>
        (node?.ToJsonString(Options) ?? "null")
            .Replace("<", "\\u003c").Replace(">", "\\u003e").Replace("&", "\\u0026")
            .Replace("\u2028", "\\u2028").Replace("\u2029", "\\u2029");

    public static string ScriptText<T>(T value) => ScriptText(JsonSerializer.SerializeToNode(value, Options));
}

/// <summary>Money in integer minor units: currency digits, major units and formatting.</summary>
public static class Money
{
    private static readonly Dictionary<string, int> Exceptions = new(StringComparer.OrdinalIgnoreCase)
    {
        ["BIF"] = 0, ["CLP"] = 0, ["DJF"] = 0, ["GNF"] = 0, ["ISK"] = 0, ["JPY"] = 0, ["KMF"] = 0, ["KRW"] = 0, ["PYG"] = 0,
        ["RWF"] = 0, ["UGX"] = 0, ["UYI"] = 0, ["VND"] = 0, ["VUV"] = 0, ["XAF"] = 0, ["XOF"] = 0, ["XPF"] = 0,
        ["BHD"] = 3, ["IQD"] = 3, ["JOD"] = 3, ["KWD"] = 3, ["LYD"] = 3, ["OMR"] = 3, ["TND"] = 3,
    };

    /// <summary>The symbols Intl uses in English for common currencies.</summary>
    internal static readonly Dictionary<string, string> Symbols = new(StringComparer.OrdinalIgnoreCase)
    {
        ["USD"] = "$", ["EUR"] = "€", ["GBP"] = "£", ["JPY"] = "¥", ["INR"] = "₹", ["KRW"] = "₩", ["CAD"] = "CA$", ["AUD"] = "A$",
        ["NZD"] = "NZ$", ["MXN"] = "MX$", ["HKD"] = "HK$", ["BRL"] = "R$", ["CNY"] = "CN¥", ["ILS"] = "₪", ["VND"] = "₫",
        ["PHP"] = "₱", ["TWD"] = "NT$",
    };

    /// <summary>Decimal places of a currency (ISO 4217): 2 for USD, 0 for JPY, 3 for KWD.</summary>
    public static int Digits(string? currency) => Exceptions.TryGetValue(currency ?? "", out var d) ? d : 2;

    /// <summary>1850 USD → 18.5.</summary>
    public static decimal ToMajor(long minor, string? currency)
    {
        var d = Digits(currency);
        decimal div = 1;
        for (var i = 0; i < d; i++) div *= 10;
        return minor / div;
    }

    /// <summary>1850 USD → "18.50", 500 JPY → "500" (for JSON-LD).</summary>
    public static string ToMajorString(long minor, string? currency) =>
        ToMajor(minor, currency).ToString("F" + Digits(currency), CultureInfo.InvariantCulture);

    /// <summary>"$18.50" from 1850 USD, in the page's locale.</summary>
    public static string Format(long minor, string? currency, string locale = "en")
    {
        var code = string.IsNullOrWhiteSpace(currency) ? "USD" : currency.Trim().ToUpperInvariant();
        var culture = Culture(locale);
        var nfi = (NumberFormatInfo)culture.NumberFormat.Clone();
        nfi.CurrencyDecimalDigits = Digits(code);
        string? symbol = null;
        try
        {
            if (!culture.Equals(CultureInfo.InvariantCulture) && new RegionInfo(culture.Name).ISOCurrencySymbol == code)
                symbol = culture.NumberFormat.CurrencySymbol;
        }
        catch (ArgumentException) { }
        symbol ??= Symbols.GetValueOrDefault(code);
        if (symbol is null)
        {
            nfi.NumberDecimalDigits = Digits(code);
            return $"{code} {ToMajor(minor, code).ToString("N", nfi)}";
        }
        nfi.CurrencySymbol = symbol;
        return ToMajor(minor, code).ToString("C", nfi);
    }

    /// <summary>"$18.00" or "$18.00 to $52.00".</summary>
    public static string FormatRange(PriceRange? range, string locale = "en")
    {
        if (range is null) return "";
        var min = Format(range.Min, range.Currency, locale);
        return range.Max > range.Min ? $"{min} to {Format(range.Max, range.Currency, locale)}" : min;
    }

    private static CultureInfo Culture(string? locale)
    {
        try { return CultureInfo.CreateSpecificCulture(string.IsNullOrWhiteSpace(locale) ? "en" : locale); }
        catch (CultureNotFoundException) { return CultureInfo.GetCultureInfo("en-US"); }
    }
}

public sealed record OptionAxis(string Name, IReadOnlyList<string> Values);

/// <summary>The variant picker: option names and values, matching a selection to a variant, availability.</summary>
public static class VariantPicker
{
    public const int MaxQuantityPerLine = 99;

    /// <summary>Option names and their values, in the order they first appear in the variants.</summary>
    public static IReadOnlyList<OptionAxis> OptionAxes(IReadOnlyList<ProductVariant> variants)
    {
        var axes = new List<(string Name, List<string> Values)>();
        foreach (var v in variants)
            foreach (var (name, value) in v.Options)
            {
                var i = axes.FindIndex(a => a.Name == name);
                if (i < 0) axes.Add((name, [value]));
                else if (!axes[i].Values.Contains(value)) axes[i].Values.Add(value);
            }
        return axes.Where(a => a.Values.Count > 0).Select(a => new OptionAxis(a.Name, a.Values)).ToList();
    }

    /// <summary>The variant whose options match the selection exactly.</summary>
    public static ProductVariant? Find(IReadOnlyList<ProductVariant> variants, IReadOnlyDictionary<string, string> selection) =>
        variants.FirstOrDefault(v =>
            v.Options.Keys.Union(selection.Keys).All(n => v.Options.GetValueOrDefault(n) == selection.GetValueOrDefault(n)));

    /// <summary>The selection for a SKU (from <c>?sku=</c>), or the first variant in stock, or the first variant.</summary>
    public static Dictionary<string, string> InitialSelection(IReadOnlyList<ProductVariant> variants, string? sku)
    {
        var v = (sku is null ? null : variants.FirstOrDefault(x => x.Sku == sku)) ?? variants.FirstOrDefault(x => x.InStock) ?? variants.FirstOrDefault();
        return v is null ? [] : new Dictionary<string, string>(v.Options);
    }

    /// <summary>Choose a value; when the other choices don't exist with it, move to the closest variant that has it.</summary>
    public static Dictionary<string, string> SelectOption(IReadOnlyList<ProductVariant> variants, Dictionary<string, string> selection, string name, string value)
    {
        var next = new Dictionary<string, string>(selection) { [name] = value };
        if (Find(variants, next) is not null) return next;
        var candidates = variants.Where(v => v.Options.GetValueOrDefault(name) == value).ToList();
        if (candidates.Count == 0) return next;
        int Score(ProductVariant v) => selection.Count(kv => kv.Key != name && v.Options.GetValueOrDefault(kv.Key) == kv.Value) * 2 + (v.InStock ? 1 : 0);
        var best = candidates.Aggregate((a, b) => Score(b) > Score(a) ? b : a);
        return new Dictionary<string, string>(best.Options);
    }

    /// <summary>For each value of an option, given the other choices: "available", "sold_out" or "unavailable".</summary>
    public static Dictionary<string, string> OptionStates(IReadOnlyList<ProductVariant> variants, Dictionary<string, string> selection, string name)
    {
        var states = new Dictionary<string, string>();
        foreach (var value in OptionAxes(variants).FirstOrDefault(a => a.Name == name)?.Values ?? [])
        {
            var v = Find(variants, new Dictionary<string, string>(selection) { [name] = value });
            states[value] = v is null ? "unavailable" : v.InStock ? "available" : "sold_out";
        }
        return states;
    }

    /// <summary>"In stock", "Only 3 left", "Sold out".</summary>
    public static string AvailabilityLabel(ProductVariant? v)
    {
        if (v is null) return "Unavailable";
        if (!v.InStock) return "Sold out";
        if (v.Stock is > 0 and <= 5) return $"Only {v.Stock} left";
        return "In stock";
    }

    /// <summary>The most a visitor can add of one variant.</summary>
    public static int MaxQuantity(ProductVariant? v)
    {
        if (v is null || !v.InStock) return 0;
        return v.Stock is { } s ? Math.Max(0, Math.Min(MaxQuantityPerLine, s)) : MaxQuantityPerLine;
    }
}
