using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Client;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Forms;

namespace Loomwork.Starter.Tests;

/// <summary>
/// File uploads in forms (spec 081): the setting with its three states, the file input, and the page's own post
/// handler, which uploads a step's file to the CMS first and keeps the upload's object as the answer in the encrypted
/// state. End to end against a fake API that has the files route.
/// </summary>
public sealed partial class FormUploadTests
{
    // ---------------------------------------------------------------- the setting

    [Theory]
    [InlineData(null, null, null, FormFiles.Upload)]          // a site takes files
    [InlineData(null, null, "true", FormFiles.Off)]           // a demo site does not, unless told to
    [InlineData("upload", null, "true", FormFiles.Upload)]
    [InlineData(" Upload ", null, null, FormFiles.Upload)]
    [InlineData("demo", null, null, FormFiles.Demo)]
    [InlineData("off", null, null, FormFiles.Off)]
    [InlineData("OFF", null, null, FormFiles.Off)]
    [InlineData("yes", null, null, FormFiles.Off)]            // an unknown value never opens uploads
    [InlineData("uploads", null, null, FormFiles.Off)]
    [InlineData("", null, null, FormFiles.Upload)]
    [InlineData("", null, "true", FormFiles.Off)]
    [InlineData("upload", "true", null, FormFiles.Demo)]      // LOOMWORK_DEMO_FILES keeps its meaning and wins
    [InlineData("off", "true", "true", FormFiles.Demo)]
    [InlineData(null, "1", null, FormFiles.Demo)]
    [InlineData("upload", "false", null, FormFiles.Upload)]
    public void The_setting_has_three_states(string? formFiles, string? demoFiles, string? demo, FormFiles expected)
    {
        var options = LaunchTests.Options(("LOOMWORK_FORM_FILES", formFiles), ("LOOMWORK_DEMO_FILES", demoFiles), ("LOOMWORK_DEMO", demo));
        Assert.Equal(expected, options.FormFiles);
        Assert.Equal(expected == FormFiles.Demo, options.DemoFiles);
    }

    [Theory]
    [InlineData(0, "0 bytes")]
    [InlineData(1023, "1023 bytes")]
    [InlineData(1024, "1 KB")]
    [InlineData(250_000, "244 KB")]
    [InlineData(1_048_576, "1.0 MB")]
    [InlineData(5_500_000, "5.2 MB")]
    public void A_size_is_written_for_people(long bytes, string text) => Assert.Equal(text, FormFileRules.SizeText(bytes));

    [Fact]
    public void A_post_may_hold_ten_megabytes_per_file_field_and_the_rest_of_the_form()
    {
        var def = FormDef.Parse(JsonNode.Parse("""{ "fields": [ { "key": "a", "type": "file" }, { "key": "b", "type": "file" }, { "key": "c", "type": "short_text" } ] }""")!);
        Assert.Equal(2 * 10 * 1024 * 1024 + 256 * 1024, FormFileRules.PostLimit(def, FormFiles.Upload));
        Assert.Equal(256 * 1024, FormFileRules.PostLimit(def, FormFiles.Demo));
        Assert.Equal(256 * 1024, FormFileRules.PostLimit(def, FormFiles.Off));
    }

    [Theory]
    [InlineData(413, """{ "details": { "errors": { "file": ["The file is larger than 10 MB"] } } }""", "The file is larger than 10 MB")]
    [InlineData(413, """{ "message": "request entity too large at /srv/app" }""", FormFileRules.TooLarge)]
    [InlineData(422, """{ "details": { "errors": { "file": "Only PDF files are accepted" } } }""", "Only PDF files are accepted")]
    [InlineData(422, """{ "code": "VALIDATION_ERROR", "message": "x" }""", FormFileRules.WrongType)]
    [InlineData(429, """{ "code": "RATE_LIMITED", "message": "20 per 600s for 203.0.113.9" }""", FormFileRules.TooMany)]
    [InlineData(500, """{ "message": "S3 bucket lw-prod is not configured" }""", FormFileRules.Failed)]
    [InlineData(404, """{ "code": "NOT_FOUND" }""", FormFileRules.Failed)]
    [InlineData(502, "<html>bad gateway</html>", FormFileRules.Failed)]
    public void A_refusal_is_said_in_the_sites_words_or_the_apis_about_the_file(int status, string body, string expected) =>
        Assert.Equal(expected, FormSubmitter.UploadError(status, body));

    // ---------------------------------------------------------------- the field

    private static readonly FormDef Apply = FormDef.Parse(JsonNode.Parse("""
        { "layout": "single", "fields": [
            { "key": "email", "type": "email", "label": "Email", "required": true },
            { "key": "resume", "type": "file", "label": "Resume", "required": true, "help": "PDF or PNG", "accept": ["application/pdf", "image/png"] } ] }
        """)!);

    private static string Render(JsonObject answers, IReadOnlyDictionary<string, string>? errors = null, FormFiles files = FormFiles.Upload) =>
        FormRenderer.Render(Apply, FormEngine.StepsFor(Apply)[0], answers, null, errors ?? new Dictionary<string, string>(),
            new FormRenderOptions { FormKey = "apply", Action = "/forms/apply", State = "s", Files = files });

    [Fact]
    public void Where_the_site_takes_files_the_field_is_a_file_input_with_its_label_and_the_form_is_multipart()
    {
        var html = Render(new JsonObject());
        Assert.Contains("<form class=\"lw-form\" method=\"post\" action=\"/forms/apply\" novalidate data-form=\"apply\" enctype=\"multipart/form-data\">", html);
        Assert.Contains("<label for=\"f-resume\">Resume <span class=\"lw-form__req\" aria-hidden=\"true\">*</span></label>", html);
        Assert.Contains("<input id=\"f-resume\" name=\"f.resume\" type=\"file\" data-lw-upload=\"resume\" accept=\"application/pdf,image/png\" aria-describedby=\"f-resume-help\" aria-required=\"true\">", html);
        Assert.DoesNotContain("data-lw-upload-attached", html);
        Assert.DoesNotContain(FormRenderer.FileBlocked, html);
        Assert.DoesNotContain(FormRenderer.FileDemoNote, html);
    }

    [Fact]
    public void A_form_without_a_file_field_is_not_multipart_and_demo_and_off_never_are()
    {
        var plain = FormDef.Parse(JsonNode.Parse("""{ "fields": [ { "key": "email", "type": "email" } ] }""")!);
        var html = FormRenderer.Render(plain, FormEngine.StepsFor(plain)[0], new JsonObject(), null, new Dictionary<string, string>(),
            new FormRenderOptions { FormKey = "x", Action = "/forms/x", State = "s", Files = FormFiles.Upload });
        Assert.DoesNotContain("enctype", html);
        Assert.DoesNotContain("enctype", Render(new JsonObject(), files: FormFiles.Demo));
        Assert.DoesNotContain("enctype", Render(new JsonObject(), files: FormFiles.Off));
        Assert.DoesNotContain("name=\"f.resume\"", Render(new JsonObject(), files: FormFiles.Demo));
        Assert.DoesNotContain("type=\"file\"", Render(new JsonObject(), files: FormFiles.Off));
    }

    [Fact]
    public void An_attached_file_is_named_with_its_size_and_can_be_replaced()
    {
        var html = Render(new JsonObject { ["resume"] = new JsonObject { ["id"] = "u1", ["name"] = "cv <final>.pdf", ["size"] = 250_000, ["type"] = "application/pdf", ["url"] = "https://media.example/forms/x/cv.pdf" } });
        Assert.Contains("<p class=\"lw-form__note\" id=\"f-resume-attached\" data-lw-upload-attached>Attached: cv &lt;final&gt;.pdf (244 KB). Choose another file to replace it.</p>", html);
        Assert.Contains("aria-describedby=\"f-resume-help f-resume-attached\">", html);
        // the address of the upload is an answer, not something the page shows
        Assert.DoesNotContain("media.example", html);
    }

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("https://evil.example/x.pdf")]
    [InlineData("//evil.example/x.pdf")]
    [InlineData("\"><script>alert(1)</script>")]
    public void The_address_of_an_upload_is_never_rendered(string url)
    {
        var html = Render(new JsonObject { ["resume"] = new JsonObject { ["id"] = "u1", ["name"] = "<img src=x onerror=alert(1)>", ["size"] = "big", ["type"] = "<b>", ["url"] = url } });
        Assert.Contains("Attached: &lt;img src=x onerror=alert(1)&gt; (0 bytes).", html);
        Assert.DoesNotContain("javascript:", html);
        Assert.DoesNotContain("evil.example", html);
        Assert.DoesNotContain("<script", html);
        Assert.DoesNotContain("<img", html);
        Assert.DoesNotContain("<b>", html);
        Assert.Empty(Regex.Matches(html, "<a "));
    }

    [Fact]
    public void An_error_is_at_the_field_and_linked_from_the_summary()
    {
        var html = Render(new JsonObject(), new Dictionary<string, string> { ["resume"] = FormFileRules.WrongType });
        Assert.Contains($"<li><a href=\"#f-resume\">Resume: {FormFileRules.WrongType}</a></li>", html);
        Assert.Contains($"<p class=\"lw-form__error\" id=\"f-resume-error\"><span class=\"visually-hidden\">Error: </span>{FormFileRules.WrongType}</p>", html);
        Assert.Contains("aria-describedby=\"f-resume-help f-resume-error\" aria-invalid=\"true\" aria-required=\"true\">", html);
        Assert.True(FormRenderer.HasControl(Apply.Field("resume"), FormFiles.Upload));
        Assert.False(FormRenderer.HasControl(Apply.Field("resume"), FormFiles.Demo));
        Assert.False(FormRenderer.HasControl(Apply.Field("resume")));
    }

    // ---------------------------------------------------------------- the post, end to end

    private const string Upload = """{ "data": { "id": "up_1", "name": "cv.pdf", "size": 9, "type": "application/pdf", "url": "https://media.example/forms/k/cv.pdf" } }""";

    private static string Application(bool required = true, bool steps = false, bool second = false) => $$"""
    { "data": { "key": "apply", "name": "Apply", "started_token": "st-1",
      "settings": { "turnstile": false, "closed": false, "closed_message": null, "save_and_continue": false },
      "definition": { "layout": "{{(steps ? "steps" : "single")}}", "fields": [
          { "key": "email", "type": "email", "label": "Email", "required": true },
          { "key": "resume", "type": "file", "label": "Resume", "required": {{(required ? "true" : "false")}} },
          {{(second ? """{ "key": "cover", "type": "file", "label": "Cover letter" },""" : "")}}
          { "key": "note", "type": "short_text", "label": "Note" } ]
          {{(steps ? """, "steps": [ { "id": "who", "fields": ["email"] }, { "id": "file", "fields": ["resume"] }, { "id": "last", "fields": ["note"] } ]""" : "")}} } } }
    """;

    /// <summary>A site that takes files, with the API's files route: what it was sent, and what it answers.</summary>
    private sealed class Site : IAsyncDisposable
    {
        public StubSite Stub { get; }
        public HttpClient Client { get; }
        public List<(string PathAndQuery, string Body)> Uploads { get; } = [];
        public Func<string, (int Status, string Body)> OnUpload { get; set; } = _ => (201, Upload);

        public Site(string form, params (string, string?)[] settings)
        {
            Stub = new StubSite(settings);
            Stub.Api.Forms["apply"] = form;
            Stub.Api.Handle = (method, pathAndQuery, body) =>
            {
                if (method != "POST" || !pathAndQuery.StartsWith("/v2/forms/apply/files/", StringComparison.Ordinal)) return null;
                lock (Uploads) Uploads.Add((pathAndQuery, body));
                return OnUpload(pathAndQuery);
            };
            Client = Stub.Client();
        }

        public async Task<(HttpStatusCode Status, string Html)> Post(string page, Action<MultipartFormDataContent> fill, params (string, string)[] fields)
        {
            var content = new MultipartFormDataContent();
            var all = Hidden(page);
            foreach (var (k, v) in fields) all[k] = v;
            foreach (var (k, v) in all) content.Add(new StringContent(v), k);
            fill(content);
            var res = await Client.PostAsync("/forms/apply", content);
            return (res.StatusCode, await res.Content.ReadAsStringAsync());
        }

        public ValueTask DisposeAsync() => Stub.DisposeAsync();
    }

    private static Dictionary<string, string> Hidden(string html) => HiddenInput().Matches(html)
        .ToDictionary(m => m.Groups[1].Value, m => WebUtility.HtmlDecode(m.Groups[2].Value));

    private static Action<MultipartFormDataContent> File(string field, string name = "cv.pdf", string text = "%PDF-1.7\n", string type = "application/pdf") => c =>
    {
        var part = new ByteArrayContent(Encoding.UTF8.GetBytes(text));
        part.Headers.ContentType = new MediaTypeHeaderValue(type);
        c.Add(part, field, name);
    };

    private static readonly Action<MultipartFormDataContent> NoFile = _ => { };

    [Fact]
    public async Task A_file_is_uploaded_first_and_its_object_is_the_fields_answer()
    {
        await using var site = new Site(Application());
        var page = await site.Client.GetStringAsync("/forms/apply");
        Assert.Contains("enctype=\"multipart/form-data\"", page);
        Assert.Contains("<input id=\"f-resume\" name=\"f.resume\" type=\"file\" data-lw-upload=\"resume\" aria-required=\"true\">", page);

        var (status, done) = await site.Post(page, File("f.resume"), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Contains("Thanks!", done);

        var (path, body) = Assert.Single(site.Uploads);
        Assert.Equal("/v2/forms/apply/files/?field=resume", path);
        Assert.Contains("name=file; filename=cv.pdf", body.Replace("\"", ""));
        Assert.Contains("%PDF-1.7", body);
        // only the file travels: no other answer, no state
        Assert.DoesNotContain("ada@example.com", body);
        Assert.DoesNotContain("__state", body);

        var sent = Assert.Single(site.Stub.Api.Submissions);
        Assert.Equal("""{"email":"ada@example.com","resume":{"id":"up_1","name":"cv.pdf","size":9,"type":"application/pdf","url":"https://media.example/forms/k/cv.pdf"}}""", sent["answers"]!.ToJsonString());
        // the upload goes before the submission, with the server-held key
        var calls = site.Stub.Api.Calls.Where(c => c.Method == "POST" && !c.Path.EndsWith("/events/")).Select(c => c.Path).ToList();
        Assert.Equal(["/v2/forms/apply/files/", "/v2/forms/apply/submissions/"], calls);
        Assert.DoesNotContain("cms_read_x", done);
        Assert.DoesNotContain("media.example", done);
    }

    [Fact]
    public async Task The_visitors_address_goes_with_the_upload_as_it_does_with_a_submission()
    {
        await using var site = new Site(Application());
        var page = await site.Client.GetStringAsync("/forms/apply");
        await site.Post(page, File("f.resume"), ("f.email", "ada@example.com"), ("action", "next"));
        var api = site.Stub.Api;
        var upload = api.Headers[api.Calls.FindIndex(c => c.Path.EndsWith("/files/"))];
        var submission = api.Headers[api.Calls.FindIndex(c => c.Path.EndsWith("/submissions/"))];
        Assert.Equal("Bearer cms_read_x", upload.Authorization!.ToString());
        foreach (var name in new[] { Security.VisitorIp.HeaderName, "X-Forwarded-For" })
            Assert.Equal(submission.TryGetValues(name, out var s) ? string.Join(',', s) : null, upload.TryGetValues(name, out var u) ? string.Join(',', u) : null);
    }

    [Fact]
    public async Task A_required_file_field_without_a_file_stops_the_step_at_the_field()
    {
        await using var site = new Site(Application());
        var page = await site.Client.GetStringAsync("/forms/apply");
        var (_, res) = await site.Post(page, NoFile, ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains("<li><a href=\"#f-resume\">Resume: This field is required</a></li>", res);
        Assert.Contains("value=\"ada@example.com\"", res);
        Assert.Empty(site.Uploads);
        Assert.Empty(site.Stub.Api.Submissions);

        // an empty file part is no file
        var (_, again) = await site.Post(page, File("f.resume", text: ""), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains("Resume: This field is required", again);
        Assert.Empty(site.Uploads);
    }

    [Fact]
    public async Task In_a_multi_step_form_the_file_is_required_on_its_step_and_survives_the_steps_after_it()
    {
        await using var site = new Site(Application(steps: true));
        var one = await site.Client.GetStringAsync("/forms/apply");
        Assert.DoesNotContain("type=\"file\"", one);
        var (_, two) = await site.Post(one, NoFile, ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains("Step 2 of 3", two);
        Assert.Contains("data-lw-upload=\"resume\"", two);

        // required: the step does not move on without it
        var (_, stuck) = await site.Post(two, NoFile, ("action", "next"));
        Assert.Contains("Step 2 of 3", stuck);
        Assert.Contains("Resume: This field is required", stuck);
        Assert.Empty(site.Uploads);

        var (_, three) = await site.Post(stuck, File("f.resume"), ("action", "next"));
        Assert.Contains("Step 3 of 3", three);
        Assert.Single(site.Uploads);

        // back to the file's step: the file is named, and stays without choosing it again
        var (_, back) = await site.Post(three, NoFile, ("action", "back"));
        Assert.Contains("data-lw-upload-attached>Attached: cv.pdf (9 bytes). Choose another file to replace it.</p>", back);
        Assert.DoesNotContain("media.example", back);
        var (_, forward) = await site.Post(back, NoFile, ("action", "next"));
        Assert.Contains("Step 3 of 3", forward);
        Assert.Single(site.Uploads);

        var (_, done) = await site.Post(forward, NoFile, ("f.note", "hello"), ("action", "next"));
        Assert.Contains("Thanks!", done);
        var sent = Assert.Single(site.Stub.Api.Submissions);
        Assert.Equal("up_1", (string)sent["answers"]!["resume"]!["id"]!);
        Assert.Equal("hello", (string)sent["answers"]!["note"]!);
    }

    [Fact]
    public async Task Choosing_another_file_replaces_the_one_attached()
    {
        await using var site = new Site(Application(steps: true));
        var one = await site.Client.GetStringAsync("/forms/apply");
        var (_, two) = await site.Post(one, NoFile, ("f.email", "ada@example.com"), ("action", "next"));
        var (_, three) = await site.Post(two, File("f.resume"), ("action", "next"));
        var (_, back) = await site.Post(three, NoFile, ("action", "back"));
        site.OnUpload = _ => (201, """{ "data": { "id": "up_2", "name": "cv-2.pdf", "size": 2048, "type": "application/pdf", "url": "https://media.example/forms/k/cv-2.pdf" } }""");
        var (_, forward) = await site.Post(back, File("f.resume", "cv-2.pdf"), ("action", "next"));
        var (_, done) = await site.Post(forward, NoFile, ("action", "next"));
        Assert.Contains("Thanks!", done);
        Assert.Equal("up_2", (string)Assert.Single(site.Stub.Api.Submissions)["answers"]!["resume"]!["id"]!);
    }

    [Theory]
    [InlineData(422, """{ "status": 422, "code": "VALIDATION_ERROR", "message": "Invalid", "details": { "errors": { "file": ["Only PDF files are accepted here"] } } }""", "Only PDF files are accepted here")]
    [InlineData(422, """{ "status": 422, "code": "VALIDATION_ERROR", "message": "Invalid", "details": { "errors": { "field": ["\"email\" is not a file field"] } } }""", FormFileRules.WrongType)]
    [InlineData(413, """{ "status": 413, "code": "PAYLOAD_TOO_LARGE", "message": "x" }""", FormFileRules.TooLarge)]
    [InlineData(429, """{ "status": 429, "code": "RATE_LIMITED", "message": "20 uploads per 600 seconds from 203.0.113.9" }""", FormFileRules.TooMany)]
    [InlineData(500, """{ "status": 500, "code": "INTERNAL", "message": "FORMS_STORAGE_BUCKET is not set (s3://lw-prod)" }""", FormFileRules.Failed)]
    public async Task A_refused_upload_is_an_error_at_the_field_and_the_other_answers_are_kept(int status, string body, string expected)
    {
        await using var site = new Site(Application()) { OnUpload = _ => (status, body) };
        var page = await site.Client.GetStringAsync("/forms/apply");
        var (code, res) = await site.Post(page, File("f.resume", "notes.txt", "hello", "text/plain"), ("f.email", "ada@example.com"), ("f.note", "keep me"), ("action", "next"));
        Assert.Equal(HttpStatusCode.OK, code);
        Assert.Contains($"<li><a href=\"#f-resume\">Resume: {WebUtility.HtmlEncode(expected)}</a></li>", res);
        Assert.Contains("value=\"ada@example.com\"", res);
        Assert.Contains("value=\"keep me\"", res);
        Assert.DoesNotContain("data-lw-upload-attached", res);
        Assert.Empty(site.Stub.Api.Submissions);
        // nothing of the API's own words about itself
        foreach (var inside in new[] { "203.0.113.9", "FORMS_STORAGE_BUCKET", "lw-prod", "INTERNAL", "RATE_LIMITED", "PAYLOAD_TOO_LARGE" }) Assert.DoesNotContain(inside, res);
    }

    [Fact]
    public async Task A_refused_replacement_keeps_the_file_that_was_attached()
    {
        await using var site = new Site(Application(steps: true));
        var one = await site.Client.GetStringAsync("/forms/apply");
        var (_, two) = await site.Post(one, NoFile, ("f.email", "ada@example.com"), ("action", "next"));
        var (_, three) = await site.Post(two, File("f.resume"), ("action", "next"));
        var (_, back) = await site.Post(three, NoFile, ("action", "back"));
        site.OnUpload = _ => (429, """{ "code": "RATE_LIMITED" }""");
        var (_, res) = await site.Post(back, File("f.resume", "other.pdf"), ("action", "next"));
        Assert.Contains($"Resume: {FormFileRules.TooMany}", res);
        Assert.Contains("Attached: cv.pdf (9 bytes)", res);
    }

    [Fact]
    public async Task One_file_per_file_field_and_nothing_else_is_read()
    {
        await using var site = new Site(Application());
        var page = await site.Client.GetStringAsync("/forms/apply");
        var (_, done) = await site.Post(page, c =>
        {
            File("f.resume", "first.pdf", "FIRST")(c);
            File("f.resume", "second.pdf", "SECOND")(c);      // a second part for the same field
            File("f.other", "stray.pdf", "STRAY")(c);         // a file under a name the form does not have
            File("f.email", "email.pdf", "EMAILFILE")(c);     // a file under the name of a field that is not a file field
            File("f.note", "note.pdf", "NOTEFILE")(c);
            File("file", "bare.pdf", "BARE")(c);
        }, ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains("Thanks!", done);
        var (path, body) = Assert.Single(site.Uploads);
        Assert.Equal("/v2/forms/apply/files/?field=resume", path);
        Assert.Contains("FIRST", body);
        foreach (var other in new[] { "SECOND", "STRAY", "EMAILFILE", "NOTEFILE", "BARE" }) Assert.DoesNotContain(other, body);
        Assert.Equal("""{"email":"ada@example.com","resume":{"id":"up_1","name":"cv.pdf","size":9,"type":"application/pdf","url":"https://media.example/forms/k/cv.pdf"}}""",
            Assert.Single(site.Stub.Api.Submissions)["answers"]!.ToJsonString());
    }

    [Fact]
    public async Task A_file_answer_typed_into_the_post_is_never_taken_for_an_upload()
    {
        await using var site = new Site(Application(required: false));
        var page = await site.Client.GetStringAsync("/forms/apply");
        var smuggled = """{"id":"up_x","name":"x.pdf","size":1,"type":"application/pdf","url":"javascript:alert(1)"}""";
        var (_, done) = await site.Post(page, NoFile, ("f.email", "ada@example.com"), ("f.resume", smuggled), ("resume", smuggled), ("action", "next"));
        Assert.Contains("Thanks!", done);
        Assert.Empty(site.Uploads);
        Assert.Equal("""{"email":"ada@example.com"}""", Assert.Single(site.Stub.Api.Submissions)["answers"]!.ToJsonString());
    }

    [Fact]
    public async Task The_state_cannot_be_changed_or_borrowed_from_another_form()
    {
        await using var site = new Site(Application(steps: true));
        site.Stub.Api.Forms["other"] = Application(steps: true).Replace("\"key\": \"apply\"", "\"key\": \"other\"");
        var one = await site.Client.GetStringAsync("/forms/apply");
        var (_, two) = await site.Post(one, NoFile, ("f.email", "ada@example.com"), ("action", "next"));
        var (_, three) = await site.Post(two, File("f.resume"), ("action", "next"));
        Assert.Contains("Step 3 of 3", three);
        var state = Hidden(three)["__state"];

        // tampered with: the form starts again, and nothing is sent
        var flipped = state[..^4] + (state[^4] == 'A' ? 'B' : 'A') + state[^3..];
        var (_, restarted) = await site.Post(three, NoFile, ("__state", flipped), ("action", "next"));
        Assert.Contains("it has started again", restarted);
        Assert.Empty(site.Stub.Api.Submissions);

        // the state of this form, posted to another form: refused the same way (the upload does not travel with it)
        var otherPage = await site.Client.GetStringAsync("/forms/other");
        var fields = Hidden(otherPage);
        fields["__state"] = state;
        fields["action"] = "next";
        var res = await site.Client.PostAsync("/forms/other", new FormUrlEncodedContent(fields));
        Assert.Contains("it has started again", await res.Content.ReadAsStringAsync());
        Assert.Empty(site.Stub.Api.Submissions);
    }

    [Fact]
    public async Task A_post_from_another_site_is_refused_before_anything_is_uploaded()
    {
        await using var site = new Site(Application());
        var page = await site.Client.GetStringAsync("/forms/apply");
        var fields = Hidden(page);

        // without the antiforgery token (what a form on another site can send: it cannot read this site's page)
        var (status, _) = await site.Post("", File("f.resume"), ("__state", fields["__state"]), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Equal(HttpStatusCode.BadRequest, status);

        // with the token but without this browser's cookie
        var stranger = site.Stub.Client();
        var content = new MultipartFormDataContent();
        foreach (var (k, v) in fields) content.Add(new StringContent(v), k);
        File("f.resume")(content);
        Assert.Equal(HttpStatusCode.BadRequest, (await stranger.PostAsync("/forms/apply", content)).StatusCode);

        // and a plain urlencoded post without the token, as before
        Assert.Equal(HttpStatusCode.BadRequest, (await site.Stub.Client().PostAsync("/forms/apply", new FormUrlEncodedContent(new Dictionary<string, string> { ["f.email"] = "a@b.co" }))).StatusCode);

        Assert.Empty(site.Uploads);
        Assert.Empty(site.Stub.Api.Submissions);
    }

    [Fact]
    public async Task A_post_over_the_forms_limit_is_refused_and_nothing_is_uploaded()
    {
        await using var site = new Site(Application());
        var page = await site.Client.GetStringAsync("/forms/apply");

        // one file field: 10 MB and 256 KB at most. A file of 11 MB is over it.
        var (status, res) = await site.Post(page, File("f.resume", text: new string('x', 11 * 1024 * 1024)), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, status);
        Assert.Contains(WebUtility.HtmlEncode(FormFileRules.PostTooLarge), res);
        Assert.Empty(site.Uploads);
        Assert.Empty(site.Stub.Api.Submissions);

        // the same without a declared length (chunked): cut off while it is read
        var content = new MultipartFormDataContent();
        foreach (var (k, v) in Hidden(page)) content.Add(new StringContent(v), k);
        content.Add(new StreamContent(new MemoryStream(new byte[11 * 1024 * 1024])), "f.resume", "big.bin");
        var request = new HttpRequestMessage(HttpMethod.Post, "/forms/apply") { Content = content };
        request.Headers.TransferEncodingChunked = true;
        var chunked = await site.Client.SendAsync(request);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, chunked.StatusCode);
        Assert.Empty(site.Uploads);
    }

    [Fact]
    public async Task A_file_within_the_posts_limit_but_over_ten_megabytes_is_refused_at_its_field()
    {
        // two file fields: the post may hold 20 MB, one file still only 10 MB
        await using var site = new Site(Application(second: true));
        var page = await site.Client.GetStringAsync("/forms/apply");
        var (status, res) = await site.Post(page, File("f.resume", text: new string('x', 10 * 1024 * 1024 + 1)), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Contains($"<li><a href=\"#f-resume\">Resume: {FormFileRules.TooLarge}</a></li>", res);
        Assert.Contains("value=\"ada@example.com\"", res);
        Assert.Empty(site.Uploads);
    }

    [Theory]
    [InlineData("off")]
    [InlineData("demo")]
    public async Task Where_the_site_takes_no_files_a_multipart_post_uploads_nothing(string mode)
    {
        await using var site = new Site(Application(required: false), ("LOOMWORK_FORM_FILES", mode));
        var page = await site.Client.GetStringAsync("/forms/apply");
        Assert.DoesNotContain("enctype", page);
        Assert.DoesNotContain("name=\"f.resume\"", page);
        var (status, done) = await site.Post(page, File("f.resume"), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Contains("Thanks!", done);
        Assert.Empty(site.Uploads);
        Assert.Equal("""{"email":"ada@example.com"}""", Assert.Single(site.Stub.Api.Submissions)["answers"]!.ToJsonString());

        // and such a site reads no more than a form without files needs
        var (big, _) = await site.Post(page, File("f.resume", text: new string('x', 300 * 1024)), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, big);
    }

    [Fact]
    public async Task Where_the_site_takes_no_files_a_required_file_field_stops_the_form_as_before()
    {
        await using var off = new Site(Application(), ("LOOMWORK_FORM_FILES", "off"));
        var page = await off.Client.GetStringAsync("/forms/apply");
        Assert.Contains(FormRenderer.FileBlocked, page);
        var (_, res) = await off.Post(page, File("f.resume"), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains($"<a href=\"#f-resume\">Resume: {FormRenderer.FileBlocked}</a>", res);
        Assert.Empty(off.Uploads);

        await using var demo = new Site(Application(), ("LOOMWORK_FORM_FILES", "upload"), ("LOOMWORK_DEMO_FILES", "true"));
        var demoPage = await demo.Client.GetStringAsync("/forms/apply");
        Assert.Contains(FormRenderer.FileDemoNote, demoPage);
        var (_, demoRes) = await demo.Post(demoPage, File("f.resume"), ("f.email", "ada@example.com"), ("action", "next"));
        Assert.Contains($"<a href=\"#f-resume\">Resume: {FormRenderer.FileDemoBlocked}</a>", demoRes);
        Assert.Empty(demo.Uploads);
    }

    [Fact]
    public async Task The_form_page_is_never_stored()
    {
        await using var site = new Site(Application());
        var page = await site.Client.GetAsync("/forms/apply");
        Assert.Contains("no-store", page.Headers.CacheControl!.ToString());
        var (_, _) = await site.Post(await page.Content.ReadAsStringAsync(), File("f.resume"), ("f.email", "ada@example.com"), ("action", "next"));
    }

    [GeneratedRegex("<input type=\"hidden\" name=\"([^\"]+)\" value=\"([^\"]*)\"")] private static partial Regex HiddenInput();
}
