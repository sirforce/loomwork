using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Commerce;

/// <summary>What a commerce route answers: an HTTP status and a JSON body for the browser.</summary>
public sealed record HandlerResult(int Status, JsonObject Body);

/// <summary>
/// The server side of the site's commerce routes: input validation, the demo safety rule and error mapping. Every
/// call goes to the CMS with the server-held key; nothing from the API is echoed to the browser except what the
/// contract says is safe (quotes, checkout sessions, order status, PROVIDER_ERROR messages).
/// </summary>
public static partial class CommerceHandlers
{
    public const int MaxLines = 50;
    public const int MaxQuantity = 99;

    public static class Messages
    {
        public const string BadRequest = "Your cart could not be read. Please refresh the page and try again.";
        public const string QuoteChanged = "Your cart changed since you opened it. Please check it and try again.";
        public const string NotEnabled = "This payment option is not available right now. Please choose another.";
        public const string ProviderError = "The payment provider could not start checkout. Please try again in a moment.";
        public const string RateLimited = "Too many attempts from your network. Please wait a few minutes and try again.";
        public const string Unavailable = "The shop is not available right now. Please try again in a few minutes.";
        public const string NotFound = "This order could not be found.";
    }

    private static HandlerResult Fail(int status, string code, string message) =>
        new(status, new JsonObject { ["ok"] = false, ["code"] = code, ["message"] = message });

    private static HandlerResult Bad() => Fail(400, "BAD_REQUEST", Messages.BadRequest);

    /// <summary>Lines from a request body: 1 to 50 lines of well-formed SKUs and whole quantities from 1 to 99.</summary>
    public static IReadOnlyList<CartLine>? ValidLines(JsonNode? raw)
    {
        if (raw is not JsonArray arr || arr.Count == 0 || arr.Count > MaxLines) return null;
        var lines = new List<CartLine>();
        foreach (var item in arr)
        {
            if (item is not JsonObject o) return null;
            if (o["sku"] is not JsonValue sv || !sv.TryGetValue(out string? sku) || sku is null || !Sku().IsMatch(sku)) return null;
            if (o["quantity"] is not JsonValue qv || qv.GetValueKind() != JsonValueKind.Number || !qv.TryGetValue(out int qty) || qty is < 1 or > MaxQuantity) return null;
            lines.Add(new CartLine(sku, qty));
        }
        return lines;
    }

    /// <summary>Map an error from the commerce API (or the network) to a response, without echoing keys or internals.</summary>
    public static HandlerResult MapError(Exception e)
    {
        var (status, code, body) = e is CommerceApiException c ? (c.Status, c.Code, c.Body as JsonObject) : (0, null, null);
        code ??= S(body?["code"]);
        if (status == 409 || code == "QUOTE_CHANGED")
        {
            var r = Fail(409, "QUOTE_CHANGED", Messages.QuoteChanged);
            r.Body["problems"] = body?["details"]?["problems"] is JsonArray problems ? problems.DeepClone() : new JsonArray();
            return r;
        }
        if (code == "PROVIDER_NOT_ENABLED" || (status == 422 && code is null)) return Fail(422, "PROVIDER_NOT_ENABLED", Messages.NotEnabled);
        if (code == "PROVIDER_ERROR" || status == 502)
        {
            var msg = S(body?["message"]);
            return Fail(502, "PROVIDER_ERROR", msg is { Length: > 0 and <= 300 } ? msg : Messages.ProviderError);
        }
        if (status == 429) return Fail(429, "RATE_LIMITED", Messages.RateLimited);
        if (status == 404) return Fail(404, "NOT_FOUND", Messages.NotFound);
        if (status is 400 or 422) return Fail(400, code is { } k && SafeCode().IsMatch(k) ? k : "BAD_REQUEST", Messages.BadRequest);
        return Fail(502, "UNAVAILABLE", Messages.Unavailable);
    }

    private static bool IsApiFailure(Exception e) => e is CommerceApiException or HttpRequestException or TaskCanceledException or JsonException;

    private static JsonObject QuoteJson(Quote q) => (JsonObject)JsonSerializer.SerializeToNode(q, CommerceJson.Options)!;

    /// <summary>POST /api/commerce/quote <c>{ lines }</c> → <c>{ ok, quote }</c>. An empty cart is quoted here.</summary>
    public static async Task<HandlerResult> QuoteAsync(CommerceApi api, JsonNode? raw, IReadOnlyDictionary<string, string> headers, CancellationToken ct)
    {
        if (raw is not JsonObject o || o["lines"] is not JsonArray arr) return Bad();
        if (arr.Count == 0)
            return new(200, new JsonObject { ["ok"] = true, ["quote"] = new JsonObject { ["currency"] = null, ["subtotal"] = 0, ["lines"] = new JsonArray(), ["problems"] = new JsonArray(), ["providers"] = new JsonArray(), ["test_mode"] = false } });
        if (ValidLines(arr) is not { } lines) return Bad();
        try
        {
            return new(200, new JsonObject { ["ok"] = true, ["quote"] = QuoteJson(await api.QuoteAsync(lines, headers, ct)) });
        }
        catch (Exception e) when (IsApiFailure(e)) { return MapError(e); }
    }

    /// <summary>
    /// POST /api/commerce/checkout <c>{ provider, lines, email?, locale? }</c> → <c>{ ok, checkout }</c>. The return URLs
    /// always point at this site. On a demo site the cart is re-quoted first and checkout is refused (403
    /// LIVE_MODE_IN_DEMO) unless the environment is in test mode, so a demo can never start a real payment.
    /// </summary>
    public static async Task<HandlerResult> CheckoutAsync(CommerceApi api, JsonNode? raw, string siteUrl, bool demo,
        IReadOnlyDictionary<string, string> headers, CancellationToken ct)
    {
        if (raw is not JsonObject o) return Bad();
        if (o["provider"] is not JsonValue pv || !pv.TryGetValue(out string? provider) || !ShopRules.ProviderIds.Contains(provider)) return Bad();
        if (ValidLines(o["lines"]) is not { } lines) return Bad();
        var email = o["email"] is JsonValue ev && ev.TryGetValue(out string? e1) && Email().IsMatch(e1) ? e1 : null;
        var locale = o["locale"] is JsonValue lv && lv.TryGetValue(out string? l1) && Locale().IsMatch(l1) ? l1 : null;
        try
        {
            if (demo && !(await api.QuoteAsync(lines, headers, ct)).TestMode)
                return Fail(403, "LIVE_MODE_IN_DEMO", ShopRules.LiveInDemoNotice);
            var (success, cancel) = ShopRules.CheckoutUrls(siteUrl);
            var body = new JsonObject { ["provider"] = provider, ["lines"] = CommerceApi.LinesJson(lines), ["success_url"] = success, ["cancel_url"] = cancel };
            if (email is not null) body["email"] = email;
            if (locale is not null) body["locale"] = locale;
            var session = (JsonObject)(await api.CheckoutAsync(body, headers, ct)).DeepClone();
            var redirect = S(session["redirect_url"]);
            if (redirect is not null)
            {
                if (SafeRedirect(redirect) is not { } safe) return Fail(502, "PROVIDER_ERROR", Messages.ProviderError);
                session["redirect_url"] = safe;
            }
            else session["redirect_url"] = null;
            return new(200, new JsonObject { ["ok"] = true, ["checkout"] = session });
        }
        catch (Exception e) when (IsApiFailure(e)) { return MapError(e); }
    }

    /// <summary>Only https URLs (or localhost, for development) may be sent to the browser as a redirect.</summary>
    public static string? SafeRedirect(string url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var u) && (u.Scheme == Uri.UriSchemeHttps || (u.Scheme == Uri.UriSchemeHttp && u.Host is "localhost" or "127.0.0.1"))
            ? u.AbsoluteUri : null;

    /// <summary>POST /api/commerce/paypal-capture <c>{ order_id, token }</c> → <c>{ ok, status }</c>.</summary>
    public static async Task<HandlerResult> PaypalCaptureAsync(CommerceApi api, JsonNode? raw, IReadOnlyDictionary<string, string> headers, CancellationToken ct)
    {
        if (raw is not JsonObject o || !ValidOrder(S(o["order_id"]), S(o["token"]))) return Bad();
        try
        {
            var res = await api.CapturePaypalAsync(S(o["order_id"])!, S(o["token"])!, headers, ct);
            var status = res["status"] is JsonValue sv && sv.TryGetValue(out string? s) ? s : "pending";
            return new(200, new JsonObject { ["ok"] = true, ["status"] = status });
        }
        catch (Exception e) when (IsApiFailure(e)) { return MapError(e); }
    }

    /// <summary>GET /api/commerce/order-status?order=&amp;token= → <c>{ ok, status, test_mode }</c> (no personal data).</summary>
    public static async Task<HandlerResult> OrderStatusAsync(CommerceApi api, string? order, string? token, IReadOnlyDictionary<string, string> headers, CancellationToken ct)
    {
        if (!ValidOrder(order, token)) return Bad();
        try
        {
            var s = await api.OrderStatusAsync(order!, token!, headers, ct);
            return new(200, new JsonObject
            {
                ["ok"] = true,
                ["status"] = s["status"] is JsonValue v && v.TryGetValue(out string? status) ? status : "pending",
                ["test_mode"] = s["test_mode"] is JsonValue t && t.TryGetValue(out bool tm) && tm,
            });
        }
        catch (Exception e) when (IsApiFailure(e)) { return MapError(e); }
    }

    /// <summary>A JSON string value, or null for anything else.</summary>
    public static string? S(JsonNode? n) => n is JsonValue v && v.GetValueKind() == JsonValueKind.String ? v.GetValue<string>() : null;

    private static bool ValidOrder(string? order, string? token) =>
        order is not null && OrderId().IsMatch(order) && token is not null && OrderToken().IsMatch(token);

    /// <summary>Headers that let the API see the visitor (rate limits) when it trusts the site as a proxy.</summary>
    public static IReadOnlyDictionary<string, string> ForwardHeaders(HttpContext ctx)
    {
        var h = ctx.Request.Headers;
        var out_ = new Dictionary<string, string>();
        var ip = (h["CF-Connecting-IP"].FirstOrDefault() ?? h["X-Forwarded-For"].FirstOrDefault()?.Split(',')[0] ?? h["X-Real-IP"].FirstOrDefault()
                  ?? ctx.Connection.RemoteIpAddress?.ToString() ?? "").Trim();
        if (Ip().IsMatch(ip)) out_["X-Forwarded-For"] = ip;
        var ua = h.UserAgent.ToString();
        if (ua.Length > 0) out_["User-Agent"] = ua.Length > 500 ? ua[..500] : ua;
        return out_;
    }

    [GeneratedRegex(@"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$")] public static partial Regex Sku();
    [GeneratedRegex(@"^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$")] private static partial Regex Email();
    [GeneratedRegex(@"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$")] private static partial Regex Locale();
    [GeneratedRegex(@"^[A-Za-z0-9_-]{1,100}$")] private static partial Regex OrderId();
    [GeneratedRegex(@"^[A-Za-z0-9_.-]{8,200}$")] private static partial Regex OrderToken();
    [GeneratedRegex(@"^[0-9a-fA-F:.]{3,45}$")] private static partial Regex Ip();
    [GeneratedRegex(@"^[A-Z_]{1,40}$")] private static partial Regex SafeCode();
}

/// <summary>The site's own commerce routes: /api/commerce/quote, checkout, paypal-capture (POST) and order-status (GET).</summary>
public static class CommerceEndpoints
{
    private const int MaxBody = 20_000;

    public static void MapCommerce(this WebApplication app)
    {
        app.MapPost("/api/commerce/quote", async (HttpContext ctx, CommerceApi api) =>
            await Post(ctx, body => CommerceHandlers.QuoteAsync(api, body, CommerceHandlers.ForwardHeaders(ctx), ctx.RequestAborted)));

        app.MapPost("/api/commerce/checkout", async (HttpContext ctx, CommerceApi api, StarterOptions options, CmsData cms) =>
            await Post(ctx, async body =>
            {
                var siteUrl = options.SiteUrl;
                if (string.IsNullOrEmpty(siteUrl))
                {
                    var site = await cms.SiteAsync(ctx.RequestAborted);
                    siteUrl = site.BaseUrl.Length > 0 ? site.BaseUrl : $"{ctx.Request.Scheme}://{ctx.Request.Host}";
                }
                return await CommerceHandlers.CheckoutAsync(api, body, siteUrl, options.Demo, CommerceHandlers.ForwardHeaders(ctx), ctx.RequestAborted);
            }));

        app.MapPost("/api/commerce/paypal-capture", async (HttpContext ctx, CommerceApi api) =>
            await Post(ctx, body => CommerceHandlers.PaypalCaptureAsync(api, body, CommerceHandlers.ForwardHeaders(ctx), ctx.RequestAborted)));

        app.MapGet("/api/commerce/order-status", async (HttpContext ctx, CommerceApi api, string? order, string? token) =>
            Respond(ctx, await CommerceHandlers.OrderStatusAsync(api, order, token, CommerceHandlers.ForwardHeaders(ctx), ctx.RequestAborted)));
    }

    private static async Task<IResult> Post(HttpContext ctx, Func<JsonNode?, Task<HandlerResult>> handle)
    {
        // Cross-site posts are refused (browsers send Sec-Fetch-Site; Origin as a fallback), like /consent.
        var site = ctx.Request.Headers["Sec-Fetch-Site"].ToString();
        var origin = ctx.Request.Headers.Origin.ToString();
        if (site is "cross-site" or "same-site" ||
            (site.Length == 0 && origin.Length > 0 && !origin.Equals($"{ctx.Request.Scheme}://{ctx.Request.Host}", StringComparison.OrdinalIgnoreCase)))
            return Respond(ctx, new HandlerResult(403, new JsonObject { ["ok"] = false, ["code"] = "FORBIDDEN", ["message"] = "Forbidden" }));
        return Respond(ctx, await handle(await ReadJson(ctx)));
    }

    /// <summary>The JSON body (at most 20 kB), or null.</summary>
    private static async Task<JsonNode?> ReadJson(HttpContext ctx)
    {
        if (ctx.Request.ContentLength > MaxBody) return null;
        var buffer = new byte[MaxBody + 1];
        var read = 0;
        int n;
        while (read < buffer.Length && (n = await ctx.Request.Body.ReadAsync(buffer.AsMemory(read), ctx.RequestAborted)) > 0) read += n;
        if (read > MaxBody) return null;
        try { return JsonNode.Parse(Encoding.UTF8.GetString(buffer, 0, read)); }
        catch (JsonException) { return null; }
    }

    private static IResult Respond(HttpContext ctx, HandlerResult r)
    {
        ctx.Response.Headers.CacheControl = "no-store";
        return Results.Text(r.Body.ToJsonString(CommerceJson.Options), "application/json; charset=utf-8", Encoding.UTF8, r.Status);
    }
}
