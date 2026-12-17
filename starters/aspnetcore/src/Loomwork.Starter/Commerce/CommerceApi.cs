using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Commerce;

/// <summary>An error answer from the commerce API: status, code, message and the JSON body (for details.problems).</summary>
public sealed class CommerceApiException(int status, string? code, string message, JsonNode? body) : Exception(message)
{
    public int Status { get; } = status;
    public string? Code { get; } = code;
    public JsonNode? Body { get; } = body;
}

/// <summary>
/// A small typed client for <c>/v2/commerce/...</c> with the server-held READ key in the Authorization header (never in
/// URLs, never sent to a browser). Visitor headers (forwarded address, user agent) can be passed for the API's rate limits.
/// </summary>
public sealed class CommerceApi(HttpClient http, StarterOptions options)
{
    public async Task<ProductList> ProductsAsync(string? category = null, int page = 1, int pageSize = ShopRules.PageSize, CancellationToken ct = default)
    {
        var q = new List<string>();
        if (!string.IsNullOrEmpty(category)) q.Add("category=" + Uri.EscapeDataString(category));
        if (page > 1) q.Add("page=" + page);
        q.Add("page_size=" + pageSize);
        var json = await SendAsync(HttpMethod.Get, "/products/?" + string.Join('&', q), null, null, ct, envelope: false);
        var data = json?["data"]?.Deserialize<List<Product>>(CommerceJson.Options) ?? [];
        var meta = json?["meta"]?.Deserialize<PageMeta>(CommerceJson.Options) ?? new PageMeta(data.Count, null, null);
        return new ProductList(data, meta);
    }

    /// <summary>One product, or null when there is none (404).</summary>
    public async Task<Product?> ProductAsync(string slug, CancellationToken ct = default)
    {
        try
        {
            var data = await SendAsync(HttpMethod.Get, $"/products/{Uri.EscapeDataString(slug)}/", null, null, ct);
            return data?.Deserialize<Product>(CommerceJson.Options);
        }
        catch (CommerceApiException e) when (e.Status == 404) { return null; }
    }

    public async Task<Quote> QuoteAsync(IReadOnlyList<CartLine> lines, IReadOnlyDictionary<string, string>? headers = null, CancellationToken ct = default)
    {
        var body = new JsonObject { ["lines"] = LinesJson(lines) };
        return NormalizeQuote(await SendAsync(HttpMethod.Post, "/quote/", body, headers, ct));
    }

    /// <summary>Starts a checkout; the session is passed on as-is (PayPal and Amazon Pay add their own fields).</summary>
    public async Task<JsonObject> CheckoutAsync(JsonObject body, IReadOnlyDictionary<string, string>? headers = null, CancellationToken ct = default) =>
        await SendAsync(HttpMethod.Post, "/checkout/", body, headers, ct) as JsonObject ?? [];

    public async Task<JsonObject> CapturePaypalAsync(string orderId, string token, IReadOnlyDictionary<string, string>? headers = null, CancellationToken ct = default) =>
        await SendAsync(HttpMethod.Post, "/checkout/paypal/capture/", new JsonObject { ["order_id"] = orderId, ["token"] = token }, headers, ct) as JsonObject ?? [];

    public async Task<JsonObject> OrderStatusAsync(string orderId, string token, IReadOnlyDictionary<string, string>? headers = null, CancellationToken ct = default) =>
        await SendAsync(HttpMethod.Get, $"/orders/{Uri.EscapeDataString(orderId)}/status/?token={Uri.EscapeDataString(token)}", null, headers, ct) as JsonObject ?? [];

    public static JsonArray LinesJson(IEnumerable<CartLine> lines) =>
        new(lines.Select(l => (JsonNode?)new JsonObject { ["sku"] = l.Sku, ["quantity"] = l.Quantity }).ToArray());

    /// <summary>A quote from the API, normalised (missing arrays become empty, unknown providers are dropped).</summary>
    public static Quote NormalizeQuote(JsonNode? node)
    {
        Quote q;
        try { q = node?.Deserialize<Quote>(CommerceJson.Options) ?? new Quote(); }
        catch (JsonException) { q = new Quote(); }
        return q with
        {
            Lines = q.Lines ?? [],
            Problems = q.Problems ?? [],
            Providers = (q.Providers ?? []).Where(p => ShopRules.ProviderIds.Contains(p)).ToList(),
        };
    }

    private async Task<JsonNode?> SendAsync(HttpMethod method, string path, JsonNode? body, IReadOnlyDictionary<string, string>? headers,
        CancellationToken ct, bool envelope = true)
    {
        using var req = new HttpRequestMessage(method, $"{options.ApiUrl}/v2/commerce{path}");
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        foreach (var (k, v) in headers ?? new Dictionary<string, string>()) req.Headers.TryAddWithoutValidation(k, v);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.ReadToken);
        if (body is not null) req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        using var res = await http.SendAsync(req, ct);
        var text = await res.Content.ReadAsStringAsync(ct);
        JsonNode? json = null;
        try { json = text.Length == 0 ? null : JsonNode.Parse(text); }
        catch (JsonException) { }
        if (!res.IsSuccessStatusCode)
        {
            var o = json as JsonObject;
            throw new CommerceApiException((int)res.StatusCode, CommerceHandlers.S(o?["code"]), CommerceHandlers.S(o?["message"]) ?? $"Request failed ({(int)res.StatusCode})", json);
        }
        if (!envelope) return json;
        return json is JsonObject obj && obj.ContainsKey("data") ? obj["data"] : json;
    }
}

/// <summary>Is there a catalog, and which providers does checkout offer? Cached like other content.</summary>
public sealed record CommerceInfo(bool Enabled, IReadOnlyList<string> Providers, bool TestMode)
{
    public static readonly CommerceInfo Off = new(false, [], false);
}

/// <summary>
/// Catalog detection: the CMS has a catalog when the products endpoint returns at least one product. The providers the
/// environment enables come from a one-line quote of the first product (the API reports them only in quotes); the
/// cart page's Content-Security-Policy uses them. Cached in <see cref="ContentCache"/> (dropped by revalidation).
/// </summary>
public sealed class CommerceCatalog(CommerceApi api, ContentCache cache, ILogger<CommerceCatalog> log)
{
    public async Task<CommerceInfo> InfoAsync(CancellationToken ct = default)
    {
        try
        {
            return await cache.GetAsync("commerce:info", () => Load(ct));
        }
        catch (Exception e) when (e is HttpRequestException or CommerceApiException or TaskCanceledException or JsonException)
        {
            // Not cached: the next request tries again.
            log.LogWarning(e, "Couldn't check the commerce catalog");
            return CommerceInfo.Off;
        }
    }

    private async Task<CommerceInfo> Load(CancellationToken ct)
    {
        ProductList list;
        try { list = await api.ProductsAsync(pageSize: 1, ct: ct); }
        catch (CommerceApiException e) when (e.Status is 400 or 401 or 403 or 404) { return CommerceInfo.Off; }
        if (list.Data.Count == 0) return CommerceInfo.Off;
        var sku = list.Data.SelectMany(p => p.Variants).FirstOrDefault()?.Sku;
        if (sku is null) return new CommerceInfo(true, [], false);
        try
        {
            var quote = await api.QuoteAsync([new CartLine(sku, 1)], null, ct);
            return new CommerceInfo(true, quote.Providers, quote.TestMode);
        }
        catch (Exception e) when (e is HttpRequestException or CommerceApiException or JsonException)
        {
            log.LogWarning(e, "Couldn't read the enabled payment providers");
            return new CommerceInfo(true, [], false);
        }
    }
}
