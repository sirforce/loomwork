using System.Net;
using System.Net.Http.Headers;
using System.Text.Json.Nodes;

namespace Loomwork.Starter.Cms;

/// <summary>
/// Plain HTTP access to API routes the typed client doesn't cover yet: the schema (admin list routes, which
/// accept a read key as a viewer), the media library, child sitemaps, llms-full.txt, the RSS feed and
/// redirect lookups. Always uses the READ key.
/// </summary>
public sealed class LoomworkRaw(HttpClient http, StarterOptions options)
{
    public async Task<JsonNode?> JsonAsync(string path, IDictionary<string, string?>? query = null, CancellationToken ct = default)
    {
        using var req = Request(path, query);
        using var res = await http.SendAsync(req, ct);
        if (res.StatusCode == HttpStatusCode.NotFound) return null;
        if (!res.IsSuccessStatusCode)
            throw new Loomwork.Client.LoomworkException((int)res.StatusCode, null, $"GET {path} failed ({(int)res.StatusCode})");
        return JsonNode.Parse(await res.Content.ReadAsStringAsync(ct));
    }

    public async Task<TextResult> TextAsync(string path, CancellationToken ct = default)
    {
        using var req = Request(path, null);
        using var res = await http.SendAsync(req, ct);
        var body = await res.Content.ReadAsStringAsync(ct);
        return new TextResult((int)res.StatusCode, res.Content.Headers.ContentType?.ToString() ?? "text/plain; charset=utf-8", body);
    }

    private HttpRequestMessage Request(string path, IDictionary<string, string?>? query)
    {
        var qs = query is null ? "" : string.Join('&', query.Where(kv => kv.Value is not null)
            .Select(kv => $"{kv.Key}={Uri.EscapeDataString(kv.Value!)}"));
        var url = $"{options.ApiUrl}/v2{path}{(qs.Length > 0 ? (path.Contains('?') ? "&" : "?") + qs : "")}";
        var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.ReadToken);
        return req;
    }
}

public sealed record TextResult(int Status, string ContentType, string Body)
{
    public bool Ok => Status is >= 200 and < 300;
}
