using System.Net;
using System.Text.Json;

namespace Loomwork.Client;

public sealed class LoomworkOptions
{
    /// <summary>The CMS API base URL, e.g. https://cms.example.com</summary>
    public string BaseUrl { get; set; } = "";
    /// <summary>An environment read key (a write key for preview).</summary>
    public string Token { get; set; } = "";
    public string? Locale { get; set; }
    public bool Preview { get; set; }
    /// <summary>
    /// Visitor claims (see <see cref="Loomwork.Client.VisitorClaims.Sign"/>) sent with every request, for
    /// members-only content. A client that holds claims belongs to one visitor: make it per request with
    /// <see cref="LoomworkClient.WithVisitor"/>, never register it as a singleton, and do not cache its answers
    /// for other visitors.
    /// </summary>
    public string? VisitorClaims { get; set; }
}

/// <summary>An error response from the Loomwork API.</summary>
public sealed class LoomworkException(int status, string? code, string message) : Exception(message)
{
    public int Status { get; } = status;
    public string? Code { get; } = code;
    /// <summary>The error's <c>details</c> object, when the API sent one (e.g. <c>problems</c> for QUOTE_CHANGED).</summary>
    public JsonElement? Details { get; init; }
}

/// <summary>Typed client for the Loomwork delivery API.</summary>
public sealed class LoomworkClient
{
    private readonly HttpClient _http;
    private readonly LoomworkOptions _options;
    private readonly string _base;
    private const string ClaimsKey = "\u0000visitor-claims";

    public LoomworkClient(HttpClient http, LoomworkOptions options)
    {
        if (string.IsNullOrWhiteSpace(options.BaseUrl)) throw new ArgumentException("BaseUrl is required", nameof(options));
        if (string.IsNullOrWhiteSpace(options.Token)) throw new ArgumentException("Token is required", nameof(options));
        _http = http;
        _options = options;
        _base = options.BaseUrl.TrimEnd('/');
        Pages = new PagesApi(this);
        Posts = new PostsApi(this);
        Collections = new CollectionsApi(this);
        Authors = new TaxonomyApi<Author>(this, "authors");
        Categories = new TaxonomyApi<Term>(this, "categories");
        Tags = new TaxonomyApi<Term>(this, "tags");
        Seo = new SeoApi(this);
        Schema = new SchemaApi(this);
        Media = new MediaApi(this);
        Forms = new FormsApi(this);
        Commerce = new CommerceApi(this);
        Docs = new DocsApi(this);
    }

    /// <summary>
    /// The same client for one visitor: every request carries their claims. Make one per request. Null or empty
    /// gives a client without claims (a visitor who is not signed in). Do not cache what it returns for others.
    /// </summary>
    public LoomworkClient WithVisitor(string? visitorClaims) =>
        new(_http, new LoomworkOptions { BaseUrl = _options.BaseUrl, Token = _options.Token, Locale = _options.Locale, Preview = _options.Preview, VisitorClaims = string.IsNullOrEmpty(visitorClaims) ? null : visitorClaims });

    public PagesApi Pages { get; }
    public PostsApi Posts { get; }
    public CollectionsApi Collections { get; }
    public TaxonomyApi<Author> Authors { get; }
    public TaxonomyApi<Term> Categories { get; }
    public TaxonomyApi<Term> Tags { get; }
    public SeoApi Seo { get; }
    /// <summary>Content model: page types and collections with their schemas (a read key is enough).</summary>
    public SchemaApi Schema { get; }
    public MediaApi Media { get; }
    /// <summary>Forms (contact and others): stored in the CMS, spam-checked with Turnstile, emailed to the site's team.</summary>
    public FormsApi Forms { get; }
    /// <summary>Commerce (spec 057): catalog, quotes, hosted checkout and order status. Money is integer minor units.</summary>
    public CommerceApi Commerce { get; }

    /// <summary>Versioned documentation (spec 075): workspaces, a version's tree of pages, and pages by path.</summary>
    public DocsApi Docs { get; }

    internal Dictionary<string, string?> Read(ReadOptions? o)
    {
        var preview = o?.Preview ?? _options.Preview;
        return new()
        {
            ["locale"] = o?.Locale ?? _options.Locale,
            ["preview"] = preview ? "1" : null,
            ["levels"] = o?.Levels?.ToString(),
            // Not a query parameter: SendAsync sends it as a header (a token never goes in a URL)
            [ClaimsKey] = o?.VisitorClaims,
        };
    }

    internal Dictionary<string, string?> List(ListOptions? o)
    {
        var q = Read(o);
        q["page"] = o?.Page?.ToString();
        q["page_size"] = o?.PageSize?.ToString();
        return q;
    }

    internal async Task<HttpResponseMessage> SendAsync(string path, IDictionary<string, string?>? query, CancellationToken ct, HttpMethod? method = null, HttpContent? content = null, IDictionary<string, string>? headers = null)
    {
        var claims = _options.VisitorClaims;
        if (query is not null && query.TryGetValue(ClaimsKey, out var own) && !string.IsNullOrEmpty(own)) claims = own;
        var parts = query?.Where(kv => kv.Value is not null && kv.Key != ClaimsKey).Select(kv => $"{kv.Key}={Uri.EscapeDataString(kv.Value!)}").ToList() ?? [];
        var url = parts.Count > 0 ? $"{_base}/v2{path}?{string.Join('&', parts)}" : $"{_base}/v2{path}";
        // The key goes in the Authorization header, so it never appears in URLs or logs
        using var request = new HttpRequestMessage(method ?? HttpMethod.Get, url) { Content = content };
        if (headers is not null)
            foreach (var (name, value) in headers) request.Headers.TryAddWithoutValidation(name, value);
        if (!string.IsNullOrEmpty(claims)) request.Headers.TryAddWithoutValidation(Loomwork.Client.VisitorClaims.Header, claims);
        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _options.Token);
        var res = await _http.SendAsync(request, ct).ConfigureAwait(false);
        if (!res.IsSuccessStatusCode)
        {
            string? code = null;
            JsonElement? details = null;
            var message = $"Request failed ({(int)res.StatusCode})";
            try
            {
                using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false));
                if (doc.RootElement.TryGetProperty("code", out var c)) code = c.GetString();
                if (doc.RootElement.TryGetProperty("message", out var m)) message = m.GetString() ?? message;
                if (doc.RootElement.TryGetProperty("details", out var d)) details = d.Clone();
            }
            catch (JsonException) { }
            throw new LoomworkException((int)res.StatusCode, code, message) { Details = details };
        }
        return res;
    }

    internal async Task<T> GetJsonAsync<T>(string path, IDictionary<string, string?>? query, CancellationToken ct)
    {
        using var res = await SendAsync(path, query, ct).ConfigureAwait(false);
        await using var stream = await res.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        return (await JsonSerializer.DeserializeAsync<T>(stream, LoomworkJson.Options, ct).ConfigureAwait(false))!;
    }

    internal async Task<T> GetDataAsync<T>(string path, IDictionary<string, string?>? query, CancellationToken ct) =>
        (await GetJsonAsync<DataEnvelope<T>>(path, query, ct).ConfigureAwait(false)).Data;

    internal async Task<string> GetTextAsync(string path, CancellationToken ct)
    {
        using var res = await SendAsync(path, null, ct).ConfigureAwait(false);
        return await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
    }

    internal static async Task<T?> OrNull<T>(Func<Task<T>> call) where T : class
    {
        try { return await call().ConfigureAwait(false); }
        catch (LoomworkException e) when (e.Status == (int)HttpStatusCode.NotFound) { return null; }
    }

    internal static string Seg(string s) => Uri.EscapeDataString(s);

    internal sealed record DataEnvelope<T>(T Data);
}

public sealed class PagesApi(LoomworkClient c)
{
    /// <summary>Pages of one type; "*" lists pages without a type.</summary>
    public Task<Paginated<Page<JsonElement>>> ListAsync(string pageType, ListOptions? o = null, CancellationToken ct = default) =>
        c.GetJsonAsync<Paginated<Page<JsonElement>>>($"/pages/{LoomworkClient.Seg(pageType)}/", c.List(o), ct);

    public Task<Paginated<Page<TFields>>> ListAsync<TFields>(string pageType, ListOptions? o = null, CancellationToken ct = default) =>
        c.GetJsonAsync<Paginated<Page<TFields>>>($"/pages/{LoomworkClient.Seg(pageType)}/", c.List(o), ct);

    public Task<Page<JsonElement>> GetAsync(string pageType, string slug, ReadOptions? o = null, CancellationToken ct = default) =>
        GetAsync<JsonElement>(pageType, slug, o, ct);

    public Task<Page<TFields>> GetAsync<TFields>(string pageType, string slug, ReadOptions? o = null, CancellationToken ct = default) =>
        c.GetDataAsync<Page<TFields>>($"/pages/{LoomworkClient.Seg(pageType)}/{LoomworkClient.Seg(slug)}/", c.Read(o), ct);

    public Task<Page<TFields>?> GetOrNullAsync<TFields>(string pageType, string slug, ReadOptions? o = null, CancellationToken ct = default) =>
        LoomworkClient.OrNull(() => GetAsync<TFields>(pageType, slug, o, ct));
}

public sealed class PostsApi(LoomworkClient c)
{
    public Task<Paginated<Post>> ListAsync(PostListOptions? o = null, CancellationToken ct = default)
    {
        var q = c.List(o);
        q["author_slug"] = o?.Author;
        q["category_slug"] = o?.Category;
        q["tag_slug"] = o?.Tag;
        q["exclude_body"] = o?.ExcludeBody == true ? "true" : null;
        return c.GetJsonAsync<Paginated<Post>>("/posts/", q, ct);
    }

    public Task<Post> GetAsync(string slug, ReadOptions? o = null, CancellationToken ct = default) =>
        c.GetDataAsync<Post>($"/posts/{LoomworkClient.Seg(slug)}/", c.Read(o), ct);

    public Task<Post?> GetOrNullAsync(string slug, ReadOptions? o = null, CancellationToken ct = default) =>
        LoomworkClient.OrNull(() => GetAsync(slug, o, ct));

    public Task<Paginated<Post>> SearchAsync(string query, ListOptions? o = null, CancellationToken ct = default)
    {
        var q = c.List(o);
        q["query"] = query;
        return c.GetJsonAsync<Paginated<Post>>("/posts/search/", q, ct);
    }
}

public sealed class CollectionsApi(LoomworkClient c)
{
    /// <summary>Items of one collection, as raw JSON objects.</summary>
    public Task<Paginated<JsonElement>> ListAsync(string key, ListOptions? o = null, CancellationToken ct = default) =>
        ListAsync<JsonElement>(key, o, ct);

    /// <summary>Items of one collection, deserialized to <typeparamref name="T"/>.</summary>
    public async Task<Paginated<T>> ListAsync<T>(string key, ListOptions? o = null, CancellationToken ct = default)
    {
        var res = await c.GetJsonAsync<KeyedEnvelope<T>>($"/content/{LoomworkClient.Seg(key)}/", c.List(o), ct).ConfigureAwait(false);
        return new Paginated<T>(res.Meta, res.Data is not null && res.Data.TryGetValue(key, out var items) ? items : []);
    }

    private sealed record KeyedEnvelope<T>(PageMeta Meta, Dictionary<string, List<T>>? Data);
}

public sealed class TaxonomyApi<T>(LoomworkClient c, string kind)
{
    public Task<IReadOnlyList<T>> ListAsync(CancellationToken ct = default) =>
        c.GetDataAsync<IReadOnlyList<T>>($"/{kind}/", null, ct);

    public Task<T> GetAsync(string slug, CancellationToken ct = default) =>
        c.GetDataAsync<T>($"/{kind}/{LoomworkClient.Seg(slug)}/", null, ct);
}

public sealed class SeoApi(LoomworkClient c)
{
    public Task<JsonElement> SiteAsync(CancellationToken ct = default) => c.GetDataAsync<JsonElement>("/seo/site/", null, ct);
    public Task<string> RobotsAsync(CancellationToken ct = default) => c.GetTextAsync("/seo/robots.txt", ct);
    public Task<string> LlmsAsync(CancellationToken ct = default) => c.GetTextAsync("/seo/llms.txt", ct);
    public Task<string> SitemapAsync(CancellationToken ct = default) => c.GetTextAsync("/seo/sitemap.xml", ct);
    public Task<IReadOnlyList<Redirect>> RedirectsAsync(CancellationToken ct = default) =>
        c.GetDataAsync<IReadOnlyList<Redirect>>("/seo/redirects/", null, ct);
}

public sealed class SchemaApi(LoomworkClient c)
{
    public Task<IReadOnlyList<PageTypeSchema>> PageTypesAsync(CancellationToken ct = default) =>
        c.GetDataAsync<IReadOnlyList<PageTypeSchema>>("/admin/page-types/", null, ct);

    public Task<IReadOnlyList<CollectionSchema>> CollectionsAsync(CancellationToken ct = default) =>
        c.GetDataAsync<IReadOnlyList<CollectionSchema>>("/admin/collections/", null, ct);

    /// <summary>The component library. A page type's schema already holds a copy of each component it uses.</summary>
    public Task<IReadOnlyList<ComponentSchema>> ComponentsAsync(CancellationToken ct = default) =>
        c.GetDataAsync<IReadOnlyList<ComponentSchema>>("/admin/components/", null, ct);
}

public sealed class MediaApi(LoomworkClient c)
{
    public Task<Paginated<MediaItem>> ListAsync(MediaListOptions? o = null, CancellationToken ct = default) =>
        c.GetJsonAsync<Paginated<MediaItem>>("/media/", new Dictionary<string, string?>
        {
            ["page"] = o?.Page?.ToString(),
            ["page_size"] = o?.PageSize?.ToString(),
            ["type"] = o?.Type,
            ["search"] = o?.Search,
        }, ct);
}

/// <summary>
/// The visitor behind a submission a site server sends on: their address (<c>X-Loomwork-Visitor-IP</c> and
/// <c>X-Forwarded-For</c>) and browser (<c>X-Loomwork-Visitor-User-Agent</c>). The API uses them only on requests
/// with a key, for its per-visitor rate limit, Turnstile and the stored entry.
/// </summary>
public sealed record FormVisitor(string? Ip = null, string? UserAgent = null);

public sealed class FormsApi(LoomworkClient c)
{
    public Task<PublicForm> GetAsync(string key, CancellationToken ct = default) =>
        c.GetDataAsync<PublicForm>($"/forms/{LoomworkClient.Seg(key)}/", null, ct);

    public Task<PublicForm?> GetOrNullAsync(string key, CancellationToken ct = default) =>
        LoomworkClient.OrNull(() => GetAsync(key, ct));

    /// <summary>A plain contact submission (spec 052 body: name, email, message).</summary>
    public Task<FormReceipt> SubmitAsync(string key, FormSubmission submission, CancellationToken ct = default) => Post(key, submission, null, ct);

    /// <summary>Answers to a builder form (spec 053).</summary>
    public Task<FormReceipt> SubmitAsync(string key, FormAnswersSubmission submission, CancellationToken ct = default) => Post(key, submission, null, ct);

    /// <summary>A plain contact submission sent on by a site server for <paramref name="visitor"/>.</summary>
    public Task<FormReceipt> SubmitAsync(string key, FormSubmission submission, FormVisitor? visitor, CancellationToken ct = default) => Post(key, submission, visitor, ct);

    /// <summary>Answers to a builder form sent on by a site server for <paramref name="visitor"/>.</summary>
    public Task<FormReceipt> SubmitAsync(string key, FormAnswersSubmission submission, FormVisitor? visitor, CancellationToken ct = default) => Post(key, submission, visitor, ct);

    public async Task EventAsync(string key, string type, CancellationToken ct = default)
    {
        using var content = new StringContent(JsonSerializer.Serialize(new { type }, LoomworkJson.Options), System.Text.Encoding.UTF8, "application/json");
        using var _ = await c.SendAsync($"/forms/{LoomworkClient.Seg(key)}/events/", null, ct, HttpMethod.Post, content).ConfigureAwait(false);
    }

    /// <summary>
    /// Upload the file of one file field (spec 081). The result is that field's answer in a submission. The stream is
    /// read from its current position and left open.
    /// </summary>
    public Task<FormUpload> UploadFileAsync(string key, string field, Stream stream, string fileName, CancellationToken ct = default) =>
        UploadFileAsync(key, field, stream, fileName, null, ct);

    /// <summary>As above, sent on by a site server for <paramref name="visitor"/>, so the API's per-visitor limit counts the visitor.</summary>
    public async Task<FormUpload> UploadFileAsync(string key, string field, Stream stream, string fileName, FormVisitor? visitor, CancellationToken ct = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(field);
        ArgumentNullException.ThrowIfNull(stream);
        ArgumentException.ThrowIfNullOrWhiteSpace(fileName);
        using var content = new MultipartFormDataContent();
        // The API reads what the file is from its content; the declared type of the part does not count
        var part = new StreamContent(new LeaveOpen(stream));
        part.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/octet-stream");
        content.Add(part, "file", fileName);
        var headers = VisitorHeaders(visitor);
        using var res = await c.SendAsync($"/forms/{LoomworkClient.Seg(key)}/files/", new Dictionary<string, string?> { ["field"] = field }, ct, HttpMethod.Post, content, headers.Count > 0 ? headers : null).ConfigureAwait(false);
        await using var answer = await res.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        return (await JsonSerializer.DeserializeAsync<LoomworkClient.DataEnvelope<FormUpload>>(answer, LoomworkJson.Options, ct).ConfigureAwait(false))!.Data;
    }

    /// <summary>Reads through to a stream that belongs to the caller: disposing the request does not close it.</summary>
    private sealed class LeaveOpen(Stream inner) : Stream
    {
        public override bool CanRead => inner.CanRead;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => inner.Read(buffer, offset, count);
        public override int Read(Span<byte> buffer) => inner.Read(buffer);
        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken ct) => inner.ReadAsync(buffer, offset, count, ct);
        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default) => inner.ReadAsync(buffer, ct);
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    private static Dictionary<string, string> VisitorHeaders(FormVisitor? visitor)
    {
        var headers = new Dictionary<string, string>();
        if (!string.IsNullOrWhiteSpace(visitor?.Ip))
        {
            headers["X-Loomwork-Visitor-IP"] = visitor.Ip;
            headers["X-Forwarded-For"] = visitor.Ip;
        }
        if (!string.IsNullOrWhiteSpace(visitor?.UserAgent)) headers["X-Loomwork-Visitor-User-Agent"] = visitor.UserAgent.Length > 500 ? visitor.UserAgent[..500] : visitor.UserAgent;
        return headers;
    }

    private async Task<FormReceipt> Post<T>(string key, T body, FormVisitor? visitor, CancellationToken ct)
    {
        using var content = new StringContent(JsonSerializer.Serialize(body, LoomworkJson.Options), System.Text.Encoding.UTF8, "application/json");
        var headers = VisitorHeaders(visitor);
        using var res = await c.SendAsync($"/forms/{LoomworkClient.Seg(key)}/submissions/", null, ct, HttpMethod.Post, content, headers.Count > 0 ? headers : null).ConfigureAwait(false);
        await using var stream = await res.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        return (await JsonSerializer.DeserializeAsync<LoomworkClient.DataEnvelope<FormReceipt>>(stream, LoomworkJson.Options, ct).ConfigureAwait(false))!.Data;
    }
}

/// <summary>Versioned documentation (spec 075). A version is a label or <c>latest</c>; a page is asked for by its path (<c>guides/install/linux</c>).</summary>
public sealed class DocsApi(LoomworkClient c)
{
    public Task<IReadOnlyList<DocWorkspace>> WorkspacesAsync(ReadOptions? o = null, CancellationToken ct = default) =>
        c.GetDataAsync<IReadOnlyList<DocWorkspace>>("/docs/", c.Read(o), ct);

    public Task<DocWorkspace> WorkspaceAsync(string workspace, ReadOptions? o = null, CancellationToken ct = default) =>
        c.GetDataAsync<DocWorkspace>($"/docs/{LoomworkClient.Seg(workspace)}/", c.Read(o), ct);

    /// <summary>The tree of a version's pages, in order.</summary>
    public Task<DocTree> TreeAsync(string workspace, string version = "latest", ReadOptions? o = null, CancellationToken ct = default) =>
        c.GetDataAsync<DocTree>($"/docs/{LoomworkClient.Seg(workspace)}/{LoomworkClient.Seg(version)}/", c.Read(o), ct);

    public Task<DocPage> PageAsync(string workspace, string version, string path, ReadOptions? o = null, CancellationToken ct = default) =>
        c.GetDataAsync<DocPage>($"/docs/{LoomworkClient.Seg(workspace)}/{LoomworkClient.Seg(version)}/{Path(path)}/", c.Read(o), ct);

    public Task<DocPage?> PageOrNullAsync(string workspace, string version, string path, ReadOptions? o = null, CancellationToken ct = default) =>
        LoomworkClient.OrNull(() => PageAsync(workspace, version, path, o, ct));

    private static string Path(string path) =>
        string.Join('/', path.Split('/', StringSplitOptions.RemoveEmptyEntries).Select(LoomworkClient.Seg));
}

public sealed class CommerceApi(LoomworkClient c)
{
    /// <summary>Published, active products with variants, availability and price ranges.</summary>
    public Task<Paginated<Product>> ProductsAsync(ProductListOptions? o = null, CancellationToken ct = default) =>
        c.GetJsonAsync<Paginated<Product>>("/commerce/products/", new Dictionary<string, string?>
        {
            ["category"] = o?.Category,
            ["page"] = o?.Page?.ToString(),
            ["page_size"] = o?.PageSize?.ToString(),
            ["locale"] = o?.Locale,
        }, ct);

    public Task<ProductDetail> ProductAsync(string slug, string? locale = null, CancellationToken ct = default) =>
        c.GetDataAsync<ProductDetail>($"/commerce/products/{LoomworkClient.Seg(slug)}/", new Dictionary<string, string?> { ["locale"] = locale }, ct);

    public Task<ProductDetail?> ProductOrNullAsync(string slug, string? locale = null, CancellationToken ct = default) =>
        LoomworkClient.OrNull(() => ProductAsync(slug, locale, ct));

    /// <summary>Re-price a cart from the published catalog. Pass the shopper's IP so per-visitor rate limits apply.</summary>
    public Task<Quote> QuoteAsync(IEnumerable<CartLine> lines, string? visitorIp = null, CancellationToken ct = default) =>
        Post<Quote>("/commerce/quote/", new { lines = lines.ToList() }, visitorIp, ct);

    /// <summary>Start a checkout. Errors: 409 QUOTE_CHANGED (<see cref="LoomworkException.Details"/> has problems), 422 PROVIDER_NOT_ENABLED, 502 PROVIDER_ERROR.</summary>
    public Task<CheckoutSession> CheckoutAsync(CheckoutRequest request, string? visitorIp = null, CancellationToken ct = default) =>
        Post<CheckoutSession>("/commerce/checkout/", request, visitorIp, ct);

    /// <summary>PayPal: capture after the buttons' onApprove.</summary>
    public Task<OrderStatusResult> CapturePayPalAsync(string orderId, string token, string? visitorIp = null, CancellationToken ct = default) =>
        Post<OrderStatusResult>("/commerce/checkout/paypal/capture/", new { order_id = orderId, token }, visitorIp, ct);

    public Task<OrderStatusResult> OrderStatusAsync(string orderId, string token, CancellationToken ct = default) =>
        c.GetDataAsync<OrderStatusResult>($"/commerce/orders/{LoomworkClient.Seg(orderId)}/status/", new Dictionary<string, string?> { ["token"] = token }, ct);

    private async Task<T> Post<T>(string path, object body, string? visitorIp, CancellationToken ct)
    {
        using var content = new StringContent(JsonSerializer.Serialize(body, body.GetType(), LoomworkJson.Options), System.Text.Encoding.UTF8, "application/json");
        var headers = visitorIp is null
            ? null
            : new Dictionary<string, string> { ["X-Loomwork-Visitor-IP"] = visitorIp, ["X-Forwarded-For"] = visitorIp };
        using var res = await c.SendAsync(path, null, ct, HttpMethod.Post, content, headers).ConfigureAwait(false);
        await using var stream = await res.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        return (await JsonSerializer.DeserializeAsync<LoomworkClient.DataEnvelope<T>>(stream, LoomworkJson.Options, ct).ConfigureAwait(false))!.Data;
    }
}
