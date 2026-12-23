using System.Net;
using System.Text;
using Loomwork.Client;

namespace Loomwork.Client.Tests;

/// <summary>Records requests and replies with canned responses.</summary>
internal sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
{
    public List<Uri> Requests { get; } = [];
    public List<string?> Authorizations { get; } = [];
    public List<string?> Claims { get; } = [];

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        Requests.Add(request.RequestUri!);
        Authorizations.Add(request.Headers.Authorization?.ToString());
        Claims.Add(request.Headers.TryGetValues("X-Loomwork-Visitor-Claims", out var c) ? string.Join(",", c) : null);
        return Task.FromResult(respond(request));
    }

    public static HttpResponseMessage Json(string json, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
}

public class ClientTests
{
    private const string Token = "cms_read_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    private static (LoomworkClient client, StubHandler handler) Create(string json, HttpStatusCode status = HttpStatusCode.OK, LoomworkOptions? options = null)
    {
        var handler = new StubHandler(_ => StubHandler.Json(json, status));
        var opts = options ?? new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token };
        return (new LoomworkClient(new HttpClient(handler), opts), handler);
    }

    private static Dictionary<string, string> Query(Uri uri) =>
        System.Web.HttpUtility.ParseQueryString(uri.Query).AllKeys.ToDictionary(k => k!, k => System.Web.HttpUtility.ParseQueryString(uri.Query)[k]!);

    [Fact]
    public async Task Lists_pages_of_a_type_with_token_and_paging()
    {
        var (client, handler) = Create("""{"meta":{"count":1,"previous_page":null,"next_page":null},"data":[{"slug":"home","page_type":"landing-page","status":"published","fields":{"headline":"Hi"}}]}""");

        var result = await client.Pages.ListAsync("landing-page", new ListOptions { Page = 2, PageSize = 5 });

        Assert.Equal("/v2/pages/landing-page/", handler.Requests[0].AbsolutePath);
        var q = Query(handler.Requests[0]);
        // The key travels in the Authorization header, never in the URL
        Assert.False(q.ContainsKey("auth_token"));
        Assert.Equal($"Bearer {Token}", handler.Authorizations[0]);
        Assert.Equal("2", q["page"]);
        Assert.Equal("5", q["page_size"]);
        Assert.Equal("home", result.Data[0].Slug);
        Assert.Equal("Hi", result.Data[0].Fields.GetProperty("headline").GetString());
    }

    [Fact]
    public async Task Gets_a_page_with_typed_fields()
    {
        var (client, _) = Create("""{"data":{"slug":"home","fields":{"headline":"Hello"}}}""");
        var page = await client.Pages.GetAsync<HomeFields>("landing-page", "home");
        Assert.Equal("Hello", page.Fields.Headline);
    }

    private sealed record HomeFields(string Headline);

    [Fact]
    public async Task Applies_default_locale_and_preview()
    {
        var (client, handler) = Create("""{"meta":{"count":0},"data":[]}""", options: new LoomworkOptions { BaseUrl = "https://cms.example", Token = Token, Locale = "fr", Preview = true });
        await client.Posts.ListAsync();
        var q = Query(handler.Requests[0]);
        Assert.Equal("fr", q["locale"]);
        Assert.Equal("1", q["preview"]);
    }

    [Fact]
    public async Task Filters_posts()
    {
        var (client, handler) = Create("""{"meta":{"count":0},"data":[]}""");
        await client.Posts.ListAsync(new PostListOptions { Category = "guides", Tag = "coffee", Author = "jane", ExcludeBody = true });
        var q = Query(handler.Requests[0]);
        Assert.Equal("guides", q["category_slug"]);
        Assert.Equal("coffee", q["tag_slug"]);
        Assert.Equal("jane", q["author_slug"]);
        Assert.Equal("true", q["exclude_body"]);
    }

    [Fact]
    public async Task Unwraps_keyed_collection_items()
    {
        var (client, handler) = Create("""{"meta":{"count":1},"data":{"faq":[{"meta":{"id":1},"question":"Q?"}]}}""");
        var items = await client.Collections.ListAsync("faq");
        Assert.Equal("/v2/content/faq/", handler.Requests[0].AbsolutePath);
        Assert.Equal("Q?", items.Data[0].GetProperty("question").GetString());
    }

    [Fact]
    public async Task Reads_text_seo_endpoints()
    {
        var handler = new StubHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("User-agent: *") });
        var client = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example", Token = Token });
        Assert.Equal("User-agent: *", await client.Seo.RobotsAsync());
        Assert.Equal("/v2/seo/robots.txt", handler.Requests[0].AbsolutePath);
    }

    [Fact]
    public async Task Throws_LoomworkException_with_status_and_message()
    {
        var (client, _) = Create("""{"status":404,"code":"NOT_FOUND","message":"Page not found"}""", HttpStatusCode.NotFound);
        var ex = await Assert.ThrowsAsync<LoomworkException>(() => client.Pages.GetAsync("landing-page", "missing"));
        Assert.Equal(404, ex.Status);
        Assert.Equal("NOT_FOUND", ex.Code);
        Assert.Equal("Page not found", ex.Message);
    }

    [Fact]
    public async Task GetOrNull_returns_null_for_404()
    {
        var (client, _) = Create("""{"message":"nope"}""", HttpStatusCode.NotFound);
        Assert.Null(await client.Posts.GetOrNullAsync("missing"));
    }

    [Fact]
    public void Requires_base_url_and_token()
    {
        Assert.Throws<ArgumentException>(() => new LoomworkClient(new HttpClient(), new LoomworkOptions { BaseUrl = "", Token = Token }));
        Assert.Throws<ArgumentException>(() => new LoomworkClient(new HttpClient(), new LoomworkOptions { BaseUrl = "https://x", Token = "" }));
    }

    [Fact]
    public async Task Lists_page_type_and_collection_schemas()
    {
        var (client, handler) = Create("""{"data":[{"id":"p","slug":"guide","name":"Guide","schema":{"fields":[{"key":"headline","name":"Headline","type":"short_text"}]},"page_count":2,"created_at":"2026-01-01T00:00:00Z"}]}""");
        var types = await client.Schema.PageTypesAsync();
        Assert.Equal("/v2/admin/page-types/", handler.Requests[0].AbsolutePath);
        Assert.Equal("guide", types[0].Slug);
        Assert.Equal("headline", types[0].Schema.GetProperty("fields")[0].GetProperty("key").GetString());

        var (client2, handler2) = Create("""{"data":[{"id":"c","key":"faqs","name":"FAQs","schema":{},"item_count":3,"created_at":"2026-01-01T00:00:00Z"}]}""");
        var cols = await client2.Schema.CollectionsAsync();
        Assert.Equal("/v2/admin/collections/", handler2.Requests[0].AbsolutePath);
        Assert.Equal(("faqs", 3), (cols[0].Key, cols[0].ItemCount));
        Assert.Null(cols[0].Version);
    }

    [Fact]
    public async Task Lists_the_component_library_and_reads_versions()
    {
        var (client, handler) = Create("""{"data":[{"key":"hero","name":"Hero","description":null,"fields":[{"key":"headline","type":"short_text"}],"version":2,"used_by":["guide"],"differs_in":[],"created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-02T00:00:00Z"}]}""");
        var parts = await client.Schema.ComponentsAsync();
        Assert.Equal("/v2/admin/components/", handler.Requests[0].AbsolutePath);
        Assert.Equal(("hero", 2, "guide"), (parts[0].Key, parts[0].Version, parts[0].UsedBy[0]));
        Assert.Equal("headline", parts[0].Fields[0].GetProperty("key").GetString());

        var (client2, _) = Create("""{"data":[{"id":"p","slug":"guide","name":"Guide","schema":{},"page_count":2,"version":4,"created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-02T00:00:00Z"}]}""");
        var types = await client2.Schema.PageTypesAsync();
        Assert.Equal(4, types[0].Version);
        Assert.Equal(2026, types[0].UpdatedAt!.Value.Year);
    }

    [Fact]
    public async Task Lists_media()
    {
        var (client, handler) = Create("""{"meta":{"count":1,"previous_page":null,"next_page":null},"data":[{"id":"m1","filename":"a.jpg","mime_type":"image/jpeg","size":10,"url":"https://m.example/a.jpg","width":800,"height":600}]}""");
        var media = await client.Media.ListAsync(new MediaListOptions { Type = "image", PageSize = 24 });
        Assert.Equal("/v2/media/", handler.Requests[0].AbsolutePath);
        Assert.Equal("image", Query(handler.Requests[0])["type"]);
        Assert.Equal((800, 600), (media.Data[0].Width, media.Data[0].Height));
    }

    [Fact]
    public async Task Submits_a_form()
    {
        string? method = null, body = null, contentType = null;
        var handler = new StubHandler(req =>
        {
            method = req.Method.Method;
            contentType = req.Content?.Headers.ContentType?.MediaType;
            body = req.Content?.ReadAsStringAsync().GetAwaiter().GetResult();
            return StubHandler.Json("""{"data":{"received":true}}""", HttpStatusCode.Accepted);
        });
        var client = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token });

        var res = await client.Forms.SubmitAsync("contact", new FormSubmission
        {
            Name = "Ada", Email = "ada@example.com", Message = "Hi", TurnstileToken = "t",
            Fields = new Dictionary<string, string> { ["company"] = "Acme" },
        });

        Assert.Equal("/v2/forms/contact/submissions/", handler.Requests[0].AbsolutePath);
        Assert.Equal(("POST", "application/json"), (method, contentType));
        Assert.Contains("\"turnstile_token\":\"t\"", body);
        Assert.Contains("\"email\":\"ada@example.com\"", body);
        Assert.DoesNotContain("page_url", body);
        Assert.True(res.Received);
    }

    [Fact]
    public async Task Uploads_a_file_for_a_file_field()
    {
        string? contentType = null, body = null, visitorIp = null, userAgent = null;
        HttpMethod? method = null;
        var handler = new StubHandler(req =>
        {
            method = req.Method;
            contentType = req.Content!.Headers.ContentType!.ToString();
            body = req.Content.ReadAsStringAsync().GetAwaiter().GetResult();
            visitorIp = req.Headers.TryGetValues("X-Loomwork-Visitor-IP", out var ip) ? string.Join(",", ip) : null;
            userAgent = req.Headers.TryGetValues("X-Loomwork-Visitor-User-Agent", out var ua) ? string.Join(",", ua) : null;
            return StubHandler.Json("""{"data":{"id":"0f8fad5b-d9cb-469f-a165-70867728950e","name":"cv.pdf","size":9,"type":"application/pdf","url":"https://media.example/o/cv.pdf"}}""", HttpStatusCode.Created);
        });
        var client = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token });

        using var stream = new MemoryStream(Encoding.ASCII.GetBytes("%PDF-1.4\n"));
        var upload = await client.Forms.UploadFileAsync("job application", "resume", stream, "my cv.pdf");

        Assert.Equal(new FormUpload("0f8fad5b-d9cb-469f-a165-70867728950e", "cv.pdf", 9, "application/pdf", "https://media.example/o/cv.pdf"), upload);
        Assert.Equal(HttpMethod.Post, method);
        Assert.Equal("/v2/forms/job%20application/files/", handler.Requests[0].AbsolutePath);
        Assert.Equal("?field=resume", handler.Requests[0].Query);
        Assert.Equal($"Bearer {Token}", handler.Authorizations[0]);
        Assert.StartsWith("multipart/form-data; boundary=", contentType);
        Assert.Contains("name=file", body!.Replace("\"", ""));
        Assert.Contains("filename=\"my cv.pdf\"", body);
        Assert.Contains("%PDF-1.4", body);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(body, "Content-Disposition: form-data"));
        Assert.Null(visitorIp);
        // The caller's stream is theirs to close
        Assert.True(stream.CanRead);

        stream.Position = 0;
        await client.Forms.UploadFileAsync("contact", "resume", stream, "cv.pdf", new FormVisitor("203.0.113.9", "Browser/1"));
        Assert.Equal("203.0.113.9", visitorIp);
        Assert.Equal("Browser/1", userAgent);
    }

    [Theory]
    [InlineData(413, null, "Request failed (413)", "Payload Too Large")]
    [InlineData(422, "VALIDATION_ERROR", "Validation failed", """{"status":422,"code":"VALIDATION_ERROR","message":"Validation failed","details":{"errors":{"file":["Files can be up to 10 MB"]}}}""")]
    [InlineData(429, "RATE_LIMITED", "Too many requests", """{"status":429,"code":"RATE_LIMITED","message":"Too many requests"}""")]
    public async Task Upload_errors_are_LoomworkExceptions(int status, string? code, string message, string body)
    {
        var (client, _) = Create(body, (HttpStatusCode)status);
        using var stream = new MemoryStream([1, 2, 3]);
        var e = await Assert.ThrowsAsync<LoomworkException>(() => client.Forms.UploadFileAsync("contact", "resume", stream, "a.png"));
        Assert.Equal((status, code, message), (e.Status, e.Code, e.Message));
        if (status == 422) Assert.Equal("Files can be up to 10 MB", e.Details!.Value.GetProperty("errors").GetProperty("file")[0].GetString());
    }

    [Fact]
    public async Task Upload_refuses_a_missing_field_or_file_name_before_sending()
    {
        var (client, handler) = Create("{}");
        using var stream = new MemoryStream([1]);
        await Assert.ThrowsAsync<ArgumentException>(() => client.Forms.UploadFileAsync("contact", "", stream, "a.png"));
        await Assert.ThrowsAsync<ArgumentException>(() => client.Forms.UploadFileAsync("contact", "resume", stream, " "));
        await Assert.ThrowsAsync<ArgumentNullException>(() => client.Forms.UploadFileAsync("contact", "resume", null!, "a.png"));
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task Reads_the_rich_content_and_the_button_of_an_ending()
    {
        var handler = new StubHandler(_ => StubHandler.Json(
            """{"data":{"received":true,"ending":{"id":"e","title":"Thanks","message":"m","redirect_url":null,"body_html":"<p>Hello <strong>Ada</strong></p>","button":{"label":"See our work","url":"/work"},"page":{"path":"/thank-you","title":"Thank you"}}}}""",
            HttpStatusCode.Accepted));
        var client = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token });

        var receipt = await client.Forms.SubmitAsync("contact", new FormAnswersSubmission { Answers = new System.Text.Json.Nodes.JsonObject { ["name"] = "Ada" } });

        Assert.Equal("<p>Hello <strong>Ada</strong></p>", receipt.Ending!.BodyHtml);
        Assert.Equal(new FormEndingButton("See our work", "/work"), receipt.Ending.Button);
        Assert.Equal("m", receipt.Ending.Message);
        Assert.Equal(new FormEndingPage("/thank-you", "Thank you"), receipt.Ending.Page);
        // Calls written before the page existed still compile
        Assert.Null(new FormEnding("e", "T", "m", null).Page);
        Assert.Null(new FormEnding("e", "T", "m", null, "<p>b</p>", new FormEndingButton("Go", "/a")).Page);
    }

    [Fact]
    public async Task Gets_a_form_and_submits_answers_and_events()
    {
        var bodies = new List<string?>();
        var handler = new StubHandler(req =>
        {
            bodies.Add(req.Content?.ReadAsStringAsync().GetAwaiter().GetResult());
            return req.RequestUri!.AbsolutePath switch
            {
                "/v2/forms/contact/" => StubHandler.Json("""{"data":{"key":"contact","name":"Contact","definition":{"fields":[{"key":"name","type":"short_text"}]},"settings":{"turnstile":true,"closed":false},"started_token":"s"}}"""),
                "/v2/forms/contact/submissions/" => StubHandler.Json("""{"data":{"received":true,"ending":{"id":"e","title":"Thanks","message":"m","redirect_url":null}}}""", HttpStatusCode.Accepted),
                _ => new HttpResponseMessage(HttpStatusCode.Accepted),
            };
        });
        var client = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token });

        var form = await client.Forms.GetAsync("contact");
        Assert.Equal(("contact", true, "s"), (form.Key, form.Settings.Turnstile, form.StartedToken));
        Assert.Equal("name", form.Definition.GetProperty("fields")[0].GetProperty("key").GetString());

        var answers = new System.Text.Json.Nodes.JsonObject { ["name"] = "Ada" };
        var receipt = await client.Forms.SubmitAsync("contact", new FormAnswersSubmission { Answers = answers, StartedToken = "s" });
        Assert.Equal("e", receipt.Ending!.Id);
        Assert.Null(receipt.Ending.BodyHtml);
        Assert.Null(receipt.Ending.Button);
        Assert.Null(receipt.Ending.Page);
        Assert.Contains("\"answers\":{\"name\":\"Ada\"}", bodies[1]);
        Assert.Contains("\"started_token\":\"s\"", bodies[1]);

        await client.Forms.EventAsync("contact", "view");
        Assert.Equal("/v2/forms/contact/events/", handler.Requests[2].AbsolutePath);
        Assert.Equal("""{"type":"view"}""", bodies[2]);
    }

    [Fact]
    public async Task Form_submissions_pass_on_the_visitor()
    {
        var seen = new List<(string? VisitorIp, string? Forwarded, string? Ua)>();
        var handler = new StubHandler(req =>
        {
            seen.Add((
                req.Headers.TryGetValues("X-Loomwork-Visitor-IP", out var v) ? v.First() : null,
                req.Headers.TryGetValues("X-Forwarded-For", out var f) ? f.First() : null,
                req.Headers.TryGetValues("X-Loomwork-Visitor-User-Agent", out var u) ? u.First() : null));
            return StubHandler.Json("""{"data":{"received":true}}""", HttpStatusCode.Accepted);
        });
        var client = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token });
        var answers = new System.Text.Json.Nodes.JsonObject { ["name"] = "Ada" };
        await client.Forms.SubmitAsync("contact", new FormAnswersSubmission { Answers = answers }, new FormVisitor("203.0.113.9", "Mozilla/5.0 Firefox/128.0"));
        await client.Forms.SubmitAsync("contact", new FormSubmission { Email = "a@b.test", Message = "m" }, new FormVisitor(UserAgent: "UA"));
        await client.Forms.SubmitAsync("contact", new FormAnswersSubmission { Answers = answers });
        Assert.Equal(("203.0.113.9", "203.0.113.9", "Mozilla/5.0 Firefox/128.0"), seen[0]);
        Assert.Equal((null, null, "UA"), seen[1]);
        Assert.Equal((null, null, null), seen[2]);
    }

    [Fact]
    public async Task Form_errors_carry_the_code()
    {
        var (client, _) = Create("""{"status":403,"code":"TURNSTILE_FAILED","message":"The spam check did not pass."}""", HttpStatusCode.Forbidden);
        var e = await Assert.ThrowsAsync<LoomworkException>(() => client.Forms.SubmitAsync("contact", new FormSubmission { Email = "a@b.test", Message = "m" }));
        Assert.Equal(("TURNSTILE_FAILED", 403), (e.Code, e.Status));
    }
}

public class CommerceTests
{
    private const string Token = "cms_read_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    [Fact]
    public async Task Reads_docs_workspaces_a_tree_and_a_page_by_path()
    {
        const string version = """{"label":"2.0","status":"published","is_latest":true,"indexable":true,"published_at":"2026-12-01T00:00:00.000Z","created_at":"2026-11-01T00:00:00.000Z"}""";
        var handler = new StubHandler(req => req.RequestUri!.AbsolutePath switch
        {
            "/v2/docs/" => StubHandler.Json("""{"data":[{"key":"api","name":"API docs","url_pattern":"/docs/{workspace}/{version}/{path}","locales":null,"latest":"2.0","versions":[VERSION]}]}""".Replace("VERSION", version)),
            "/v2/docs/api/latest/" => StubHandler.Json("""{"data":{"workspace":{"key":"api","name":"API docs"},"version":VERSION,"locale":"en","pages":[{"slug":"guides","path":"guides","title":"Guides","summary":null,"children":[{"slug":"install","path":"guides/install","title":"Install","summary":"How","children":[]}]}]}}""".Replace("VERSION", version)),
            "/v2/docs/api/2.0/guides/install/" => StubHandler.Json("""{"data":{"slug":"install","path":"guides/install","title":"Install","status":"published","published":null,"updated":"2026-12-01T00:00:00.000Z","access":{"mode":"public","tags":[]},"locale":"en","fields":{"title":"Install","body":"<p>b</p>"},"breadcrumbs":[{"title":"Guides","path":"guides"},{"title":"Install","path":"guides/install"}],"previous":{"title":"Guides","path":"guides"},"next":null,"workspace":{"key":"api","name":"API docs"},"version":VERSION,"latest":{"label":"2.0","path":null},"seo":{"title":"t"}}}""".Replace("VERSION", version)),
            _ => StubHandler.Json("""{"status":404,"code":"NOT_FOUND","message":"nf"}""", HttpStatusCode.NotFound),
        });
        var client = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token });

        var workspaces = await client.Docs.WorkspacesAsync();
        Assert.Equal(("api", "2.0", true), (workspaces[0].Key, workspaces[0].Latest, workspaces[0].Versions[0].IsLatest));
        var tree = await client.Docs.TreeAsync("api");
        Assert.Equal("guides/install", tree.Pages[0].Children[0].Path);
        var page = await client.Docs.PageAsync("api", "2.0", "/guides/install/");
        Assert.Equal(("Install", "Guides", "<p>b</p>", "2.0"), (page.Title, page.Previous!.Title, page.Fields.GetProperty("body").GetString(), page.Latest!.Label));
        Assert.Null(page.Next);
        Assert.Null(await client.Docs.PageOrNullAsync("api", "2.0", "gone"));
    }

    [Fact]
    public async Task Lists_products_and_gets_one()
    {
        var handler = new StubHandler(req => req.RequestUri!.AbsolutePath switch
        {
            "/v2/commerce/products/" => StubHandler.Json("""{"data":[{"id":12,"slug":"ethiopia-guji","title":"Ethiopia Guji","summary":"s","images":[{"url":"https://m/x.png","alt":"x"}],"category":{"slug":"single-origin","title":"Single origin"},"price_range":{"min":1800,"max":5200,"currency":"USD"},"variants":[{"sku":"EO-GUJI-340-WB","title":"340 g / Whole bean","options":{"size":"340 g","grind":"Whole bean"},"price":1800,"compare_at_price":null,"currency":"USD","in_stock":true,"stock":40,"image":null}]}],"meta":{"count":1,"previous_page":null,"next_page":null}}"""),
            "/v2/commerce/products/ethiopia-guji/" => StubHandler.Json("""{"data":{"id":12,"slug":"ethiopia-guji","title":"Ethiopia Guji","summary":null,"images":[],"category":null,"price_range":null,"variants":[],"description":"<p>d</p>","related":[{"slug":"kettle","title":"Kettle","images":[],"price_range":{"min":6500,"max":6500,"currency":"USD"}}],"seo":{"title":"t"}}}"""),
            _ => StubHandler.Json("""{"status":404,"code":"NOT_FOUND","message":"nf"}""", HttpStatusCode.NotFound),
        });
        var client = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token });

        var list = await client.Commerce.ProductsAsync(new ProductListOptions { Category = "single-origin", PageSize = 5 });
        Assert.Equal("?category=single-origin&page_size=5", handler.Requests[0].Query);
        var v = list.Data[0].Variants[0];
        Assert.Equal(("EO-GUJI-340-WB", 1800L, "Whole bean", 40), (v.Sku, v.Price, v.Options["grind"], v.Stock!.Value));
        Assert.Equal(5200, list.Data[0].PriceRange!.Max);

        var p = await client.Commerce.ProductAsync("ethiopia-guji");
        Assert.Equal(("<p>d</p>", "kettle"), (p.Description, p.Related[0].Slug));
        Assert.Null(await client.Commerce.ProductOrNullAsync("gone"));
    }

    [Fact]
    public async Task Quotes_checks_out_captures_and_reads_status()
    {
        var bodies = new List<string?>();
        var forwarded = new List<string?>();
        var visitorIps = new List<string?>();
        var handler = new StubHandler(req =>
        {
            bodies.Add(req.Content?.ReadAsStringAsync().GetAwaiter().GetResult());
            forwarded.Add(req.Headers.TryGetValues("X-Forwarded-For", out var f) ? f.First() : null);
            visitorIps.Add(req.Headers.TryGetValues("X-Loomwork-Visitor-IP", out var v) ? v.First() : null);
            return req.RequestUri!.AbsolutePath switch
            {
                "/v2/commerce/quote/" => StubHandler.Json("""{"data":{"currency":"USD","subtotal":3600,"lines":[{"sku":"A","quantity":2,"unit_price":1800,"total":3600,"title":"T","variant_title":"V","image":null,"product_slug":"t"}],"problems":[],"providers":["stripe","paypal"],"test_mode":true}}"""),
                "/v2/commerce/checkout/" => StubHandler.Json("""{"data":{"order_id":"o1","token":"tok","provider":"paypal","redirect_url":null,"paypal_order_id":"PP1","client_id":"cid"}}""", HttpStatusCode.Created),
                "/v2/commerce/checkout/paypal/capture/" => StubHandler.Json("""{"data":{"status":"paid","test_mode":true}}"""),
                _ => StubHandler.Json("""{"data":{"status":"pending","test_mode":true}}"""),
            };
        });
        var client = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token });

        var q = await client.Commerce.QuoteAsync([new CartLine("A", 2)], "203.0.113.9");
        Assert.Equal((3600L, 1800L, true), (q.Subtotal, q.Lines[0].UnitPrice, q.TestMode));
        Assert.Equal("""{"lines":[{"sku":"A","quantity":2}]}""", bodies[0]);
        Assert.Equal("203.0.113.9", forwarded[0]);
        Assert.Equal("203.0.113.9", visitorIps[0]);

        var s = await client.Commerce.CheckoutAsync(new CheckoutRequest { Provider = "paypal", Lines = [new CartLine("A", 2)], SuccessUrl = "https://s/{ORDER_ID}", CancelUrl = "https://s/cart" });
        Assert.Equal(("o1", "PP1", "cid", null), (s.OrderId, s.PaypalOrderId, s.ClientId, s.RedirectUrl));
        Assert.Contains("\"success_url\":\"https://s/{ORDER_ID}\"", bodies[1]);
        Assert.DoesNotContain("email", bodies[1]);

        var cap = await client.Commerce.CapturePayPalAsync("o1", "tok");
        Assert.Equal("paid", cap.Status);
        Assert.Equal("""{"order_id":"o1","token":"tok"}""", bodies[2]);

        var st = await client.Commerce.OrderStatusAsync("o1", "tok");
        Assert.Equal("/v2/commerce/orders/o1/status/", handler.Requests[3].AbsolutePath);
        Assert.Equal("?token=tok", handler.Requests[3].Query);
        Assert.Equal("pending", st.Status);
    }

    [Fact]
    public async Task Quote_changed_errors_carry_the_problems()
    {
        var handler = new StubHandler(_ => StubHandler.Json("""{"status":409,"code":"QUOTE_CHANGED","message":"The cart changed","details":{"problems":[{"sku":"A","code":"OUT_OF_STOCK","message":"m","available":0}]}}""", HttpStatusCode.Conflict));
        var client = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token });
        var e = await Assert.ThrowsAsync<LoomworkException>(() => client.Commerce.CheckoutAsync(new CheckoutRequest { Provider = "stripe", Lines = [], SuccessUrl = "x", CancelUrl = "y" }));
        Assert.Equal(("QUOTE_CHANGED", 409), (e.Code, e.Status));
        Assert.Equal("OUT_OF_STOCK", e.Details!.Value.GetProperty("problems")[0].GetProperty("code").GetString());
    }
}

public class DependencyInjectionTests
{
    [Fact]
    public void Resolves_a_configured_client()
    {
        var services = new Microsoft.Extensions.DependencyInjection.ServiceCollection();
        services.AddLoomworkClient(o => { o.BaseUrl = "https://cms.example"; o.Token = "cms_read_x"; });
        using var provider = Microsoft.Extensions.DependencyInjection.ServiceCollectionContainerBuilderExtensions.BuildServiceProvider(services);
        Assert.NotNull(Microsoft.Extensions.DependencyInjection.ServiceProviderServiceExtensions.GetRequiredService<LoomworkClient>(provider));
    }
}
