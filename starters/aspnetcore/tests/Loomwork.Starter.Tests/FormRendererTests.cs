using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Loomwork.Client;
using Loomwork.Starter.Forms;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Primitives;

namespace Loomwork.Starter.Tests;

public sealed class FormRendererTests
{
    private static readonly FormDef Every = FormDef.Parse("""
    { "layout": "single", "fields": [
        { "key": "intro", "type": "heading", "text": "Tell us about it" },
        { "key": "note", "type": "statement", "text": "It takes two minutes." },
        { "key": "part", "type": "section", "label": "Contact" },
        { "key": "name", "type": "short_text", "label": "Name", "help": "As on your ID", "placeholder": "Ada" },
        { "key": "bio", "type": "long_text", "label": "Bio", "validation": { "max_length": 300 } },
        { "key": "email", "type": "email", "label": "Email", "required": true },
        { "key": "phone", "type": "phone", "label": "Phone" },
        { "key": "site", "type": "url", "label": "Website" },
        { "key": "guests", "type": "number", "label": "Guests" },
        { "key": "total", "type": "calculation", "label": "Estimate", "formula": "{guests} * 45", "decimals": 0 },
        { "key": "day", "type": "date", "label": "Day" },
        { "key": "at", "type": "time", "label": "Time" },
        { "key": "one", "type": "single_choice", "label": "One", "options": [ { "value": "a", "label": "A" }, { "value": "b", "label": "B" } ] },
        { "key": "many", "type": "multi_choice", "label": "Many", "options": [ { "value": "a", "label": "A" }, { "value": "b", "label": "B" } ] },
        { "key": "pick", "type": "dropdown", "label": "Pick", "options": [ { "value": "x", "label": "X" } ] },
        { "key": "ok", "type": "yes_no", "label": "OK?" },
        { "key": "stars", "type": "rating", "label": "Stars", "max": 5 },
        { "key": "nps", "type": "nps", "label": "Recommend?" },
        { "key": "feel", "type": "scale", "label": "Feel", "min": 1, "max": 7, "labels": { "min": "Bad", "max": "Great" } },
        { "key": "agree", "type": "consent", "label": "I agree", "required": true },
        { "key": "who", "type": "name", "label": "Full name" },
        { "key": "where", "type": "address", "label": "Address", "parts": ["line1", "city", "postal_code"] },
        { "key": "cv", "type": "file", "label": "CV" },
        { "key": "src", "type": "hidden", "source": "query" } ] }
    """);

    private static FormRenderOptions Opts(bool demo = false) => new()
    {
        FormKey = "everything", Action = "/forms/everything", State = "STATE", AntiforgeryToken = "AF", Demo = demo,
    };

    private static string Render(JsonObject? answers = null, IReadOnlyDictionary<string, string>? errors = null, FormRenderOptions? o = null) =>
        FormRenderer.Render(Every, FormEngine.StepsFor(Every)[0], answers ?? new JsonObject(), null, errors ?? new Dictionary<string, string>(), o ?? Opts());

    [Fact]
    public void Renders_a_native_control_for_every_field_type()
    {
        var html = Render(new JsonObject { ["guests"] = "12", ["one"] = "b", ["many"] = new JsonArray("a"), ["ok"] = "yes", ["stars"] = "4" });
        foreach (var fragment in new[]
        {
            "<h2 class=\"lw-form__heading\">Tell us about it</h2>",
            "It takes two minutes.",
            "<h3 class=\"lw-form__section\">Contact</h3>",
            "<label for=\"f-name\">Name</label><p class=\"lw-form__help\" id=\"f-name-help\">As on your ID</p>",
            "placeholder=\"Ada\" aria-describedby=\"f-name-help\"",
            "<textarea id=\"f-bio\" name=\"f.bio\" rows=\"6\" maxlength=\"300\"",
            "type=\"email\" value=\"\" autocomplete=\"email\"",
            "aria-required=\"true\"",
            "type=\"tel\"",
            "type=\"url\"",
            "id=\"f-guests\" name=\"f.guests\" type=\"text\" inputmode=\"decimal\" value=\"12\"",
            "<output id=\"f-total\" class=\"lw-form__output\" aria-live=\"polite\">540</output>",
            "type=\"date\"",
            "type=\"time\"",
            "role=\"radiogroup\"><legend>One</legend>",
            "id=\"f-one-1\" name=\"f.one\" type=\"radio\" value=\"b\" checked",
            "id=\"f-many-0\" name=\"f.many\" type=\"checkbox\" value=\"a\" checked",
            "<select id=\"f-pick\" name=\"f.pick\"><option value=\"\">Choose…</option><option value=\"x\">X</option>",
            "id=\"f-ok-0\" name=\"f.ok\" type=\"radio\" value=\"yes\" checked",
            "<label for=\"f-stars-3\">4 of 5</label>",
            "id=\"f-stars-3\" name=\"f.stars\" type=\"radio\" value=\"4\" checked",
            "id=\"f-nps-10\" name=\"f.nps\" type=\"radio\" value=\"10\"",
            "1: Bad", "7: Great",
            "<input id=\"f-agree\" name=\"f.agree\" type=\"checkbox\" value=\"true\"",
            "name=\"f.who.first\" type=\"text\" autocomplete=\"given-name\"",
            "name=\"f.who.last\" type=\"text\" autocomplete=\"family-name\"",
            "name=\"f.where.line1\"", "name=\"f.where.postal_code\"",
            "File uploads aren't available on this site",
            "name=\"website\" type=\"text\" tabindex=\"-1\"",
            "<input type=\"hidden\" name=\"__state\" value=\"STATE\">",
            "<input type=\"hidden\" name=\"__RequestVerificationToken\" value=\"AF\">",
            "<button class=\"button button--primary\" type=\"submit\" name=\"action\" value=\"next\">Send</button>",
        })
            Assert.Contains(fragment, html);
        Assert.DoesNotContain("f.src", html);
        Assert.DoesNotContain("value=\"back\"", html);
        Assert.DoesNotContain("name=\"f.where.country\"", html);
    }

    [Fact]
    public void Links_errors_from_a_summary_and_from_each_field()
    {
        var html = Render(errors: new Dictionary<string, string> { ["email"] = "Please enter a valid email address", ["one"] = "Please choose one of the options", ["who"] = "Please enter a first and last name" });
        Assert.Contains("<div class=\"lw-form__errors\" id=\"form-errors\" role=\"alert\" tabindex=\"-1\" autofocus><h2>There are 3 problems</h2>", html);
        Assert.Contains("<a href=\"#f-email\">Email: Please enter a valid email address</a>", html);
        Assert.Contains("<a href=\"#f-one-0\">One: Please choose one of the options</a>", html);
        Assert.Contains("<a href=\"#f-who-first\">Full name: Please enter a first and last name</a>", html);
        Assert.Contains("<p class=\"lw-form__error\" id=\"f-email-error\"><span class=\"visually-hidden\">Error: </span>Please enter a valid email address</p>", html);
        Assert.Contains("aria-describedby=\"f-email-error\" aria-invalid=\"true\"", html);
        Assert.Contains("role=\"radiogroup\" aria-describedby=\"f-one-error\" aria-invalid=\"true\"", html);
    }

    private static readonly FormDef Apply = FormDef.Parse("""
    { "layout": "single", "fields": [
        { "key": "email", "type": "email", "label": "Email", "required": true },
        { "key": "resume", "type": "file", "label": "Resume", "required": true },
        { "key": "ref", "type": "hidden", "source": "query" } ] }
    """);

    private static string RenderApply(IReadOnlyDictionary<string, string>? errors = null, string? message = null) =>
        FormRenderer.Render(Apply, FormEngine.StepsFor(Apply)[0], new JsonObject(), null, errors ?? new Dictionary<string, string>(),
            Opts() with { Message = message });

    [Fact]
    public void An_optional_file_field_shows_the_plain_note_and_no_required_mark()
    {
        var html = Render();
        Assert.Contains("<p class=\"lw-form__label\" id=\"f-cv\" tabindex=\"-1\">CV</p>", html);
        Assert.Contains("File uploads aren't available on this site. You can add a link in another field instead.", html);
        Assert.DoesNotContain("cannot take files", html);
    }

    [Fact]
    public void A_required_file_field_shows_the_required_mark_and_says_the_form_cannot_be_sent_here()
    {
        var html = RenderApply();
        Assert.Contains("<p class=\"lw-form__label\" id=\"f-resume\" tabindex=\"-1\">Resume <span class=\"lw-form__req\" aria-hidden=\"true\">*</span></p>", html);
        Assert.Contains($"<p class=\"lw-form__note\">{FormRenderer.FileBlocked}</p>", html);
        Assert.DoesNotContain("File uploads aren't available", html);
        Assert.DoesNotContain("lw-form__errors", html);
    }

    [Fact]
    public void A_refused_required_file_field_is_in_the_summary_and_is_the_error_at_the_field()
    {
        var errors = FormRenderer.SiteErrors(Apply, FormEngine.ValidateStep(Apply, "all", new JsonObject { ["email"] = "ada@example.com" }));
        Assert.Equal(new Dictionary<string, string> { ["resume"] = FormRenderer.FileBlocked }, errors);
        var html = RenderApply(errors);
        Assert.Contains("role=\"alert\" tabindex=\"-1\" autofocus><h2>There is a problem</h2>", html);
        Assert.Contains($"<li><a href=\"#f-resume\">Resume: {FormRenderer.FileBlocked}</a></li>", html);
        Assert.Contains($"<p class=\"lw-form__error\" id=\"f-resume-error\"><span class=\"visually-hidden\">Error: </span>{FormRenderer.FileBlocked}</p>", html);
        Assert.DoesNotContain("lw-form__note", html);
    }

    [Fact]
    public void An_optional_file_field_gives_no_error()
    {
        var optional = Apply with { Fields = Apply.Fields.Select(f => f.Type == "file" ? f with { Required = false } : f).ToList() };
        Assert.Empty(FormEngine.ValidateStep(optional, "all", new JsonObject { ["email"] = "ada@example.com" }));
    }

    [Fact]
    public void Errors_for_fields_without_a_control_are_listed_in_the_summary_without_a_link()
    {
        var html = RenderApply(new Dictionary<string, string> { ["email"] = "Use a work email address", ["ref"] = "Too long", ["gone"] = "Not a field" });
        Assert.Contains("<h2>There are 3 problems</h2>", html);
        Assert.Contains("<li><a href=\"#f-email\">Email: Use a work email address</a></li>", html);
        Assert.Contains("<li>Ref: Too long</li>", html);
        Assert.Contains("<li>Gone: Not a field</li>", html);
    }

    private static string RenderDemo(bool required, IReadOnlyDictionary<string, string>? errors = null)
    {
        var def = FormDef.Parse($$"""
        { "layout": "single", "fields": [
            { "key": "email", "type": "email", "label": "Email", "required": true },
            { "key": "resume", "type": "file", "label": "Resume", "required": {{(required ? "true" : "false")}}, "accept": ["application/pdf", "image/png"] } ] }
        """);
        return FormRenderer.Render(def, FormEngine.StepsFor(def)[0], new JsonObject(), null, errors ?? new Dictionary<string, string>(), Opts() with { Files = FormFiles.Demo });
    }

    [Fact]
    public void Demonstration_mode_renders_a_file_picker_that_can_send_nothing()
    {
        var html = RenderDemo(required: false);
        Assert.Contains("<label for=\"f-resume\">Resume</label><input id=\"f-resume\" type=\"file\" accept=\"application/pdf,image/png\" aria-describedby=\"f-resume-note\">" +
                        $"<p class=\"lw-form__note\" id=\"f-resume-note\">{FormRenderer.FileDemoNote}</p>", html);
        // no name on the input and no multipart form: a browser never posts the file
        Assert.DoesNotContain("name=\"f.resume\"", html);
        Assert.DoesNotContain("enctype", html);
        Assert.DoesNotContain("multipart", html);
        Assert.DoesNotContain("File uploads aren't available", html);
        // off by default
        Assert.DoesNotContain("type=\"file\"", Render());
    }

    [Fact]
    public void Demonstration_mode_marks_a_required_file_field_and_says_the_form_cannot_be_sent()
    {
        var html = RenderDemo(required: true);
        Assert.Contains("<label for=\"f-resume\">Resume <span class=\"lw-form__req\" aria-hidden=\"true\">*</span></label>", html);
        Assert.Contains($"<p class=\"lw-form__note\" id=\"f-resume-note\">{FormRenderer.FileDemoNote} {FormRenderer.FileDemoBlocked}</p>", html);

        var errors = FormRenderer.SiteErrors(Apply, new Dictionary<string, string> { ["resume"] = "This field is required" }, files: FormFiles.Demo);
        Assert.Equal(FormRenderer.FileDemoBlocked, errors["resume"]);
        var refused = RenderDemo(required: true, errors);
        Assert.Contains($"<li><a href=\"#f-resume\">Resume: {FormRenderer.FileDemoBlocked}</a></li>", refused);
        Assert.Contains($"<p class=\"lw-form__error\" id=\"f-resume-error\"><span class=\"visually-hidden\">Error: </span>{FormRenderer.FileDemoBlocked}</p>", refused);
        Assert.Contains("<input id=\"f-resume\" type=\"file\"", refused);
    }

    [Fact]
    public void Reading_a_step_ignores_anything_posted_for_a_file_field()
    {
        var answers = new JsonObject();
        var posted = new FormCollection(new Dictionary<string, StringValues> { ["f.email"] = "ada@example.com", ["f.resume"] = "cv.pdf" });
        FormRenderer.ReadStep(Apply, FormEngine.StepsFor(Apply)[0], posted, answers);
        Assert.Equal("""{"email":"ada@example.com"}""", answers.ToJsonString());
    }

    [Fact]
    public void Shows_progress_back_turnstile_and_the_demo_note_when_asked()
    {
        var html = Render(o: Opts(demo: true) with { StepNumber = 2, StepCount = 3, ShowBack = true, IsFinal = true, TurnstileSiteKey = "KEY", TrackView = true });
        Assert.Contains("Step 2 of 3", html);
        Assert.Contains("value=\"back\" formnovalidate>Back</button>", html);
        Assert.True(html.IndexOf("value=\"next\"", StringComparison.Ordinal) < html.IndexOf("value=\"back\"", StringComparison.Ordinal), "Next must come first so Enter continues");
        Assert.Contains("<div class=\"cf-turnstile\" data-sitekey=\"KEY\"", html);
        Assert.Contains("data-track=\"form_view\" data-track-form=\"everything\"", html);
        Assert.Contains("goes to the Loomwork team", html);
        Assert.DoesNotContain("cf-turnstile", Render(o: Opts() with { IsFinal = false, TurnstileSiteKey = "KEY" }));
        // The first step (and a single-step form) has no Back button
        Assert.DoesNotContain(">Back<", Render(o: Opts() with { IsFinal = true }));
    }

    [Fact]
    public void Encodes_everything_it_echoes()
    {
        var html = Render(new JsonObject { ["name"] = "\"><script>alert(1)</script>" });
        Assert.DoesNotContain("<script>alert", html);
        Assert.Contains("&quot;&gt;&lt;script&gt;", html);
    }

    [Fact]
    public void Places_unlisted_calculation_fields_after_the_field_they_follow()
    {
        var def = FormDef.Parse("""
        { "fields": [ { "key": "guests", "type": "number", "label": "Guests" }, { "key": "total", "type": "calculation", "formula": "{guests} * 2" },
                      { "key": "notes", "type": "long_text", "label": "Notes" } ] }
        """);
        var steps = FormEngine.StepsFor(def);
        Assert.Equal(["guests", "total"], FormRenderer.FieldsOf(def, steps[0]).Select(f => f.Key));
        Assert.Equal(["notes"], FormRenderer.FieldsOf(def, steps[1]).Select(f => f.Key));
    }

    [Fact]
    public void Reads_a_steps_answers_and_clears_what_was_unchecked()
    {
        var answers = new JsonObject { ["agree"] = "true", ["many"] = new JsonArray("a"), ["other"] = "kept" };
        var form = new FormCollection(new Dictionary<string, StringValues>
        {
            ["f.name"] = "Ada", ["f.many"] = new StringValues(["a", "b"]), ["f.who.first"] = "Ada", ["f.who.last"] = "Lovelace",
            ["f.where.city"] = "Annapolis", ["f.src"] = "forged", ["f.total"] = "999",
        });
        FormRenderer.ReadStep(Every, FormEngine.StepsFor(Every)[0], form, answers);
        Assert.Equal("Ada", (string?)answers["name"]);
        Assert.Equal("""["a","b"]""", answers["many"]!.ToJsonString());
        Assert.Equal("""{"first":"Ada","last":"Lovelace"}""", answers["who"]!.ToJsonString());
        Assert.Equal("""{"city":"Annapolis"}""", answers["where"]!.ToJsonString());
        Assert.False(answers.ContainsKey("agree"));
        Assert.False(answers.ContainsKey("src"));
        Assert.False(answers.ContainsKey("total"));
        Assert.Equal("kept", (string?)answers["other"]);
    }
}

public sealed class FormSubmitterTests
{
    private sealed class Fixed(int status, string body) : HttpMessageHandler
    {
        public string? Sent;
        public HttpRequestMessage? Request;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Request = request;
            Sent = request.Content is null ? null : await request.Content.ReadAsStringAsync(ct);
            return new HttpResponseMessage((HttpStatusCode)status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }

    private static (FormSubmitter, Fixed) Submitter(int status, string body)
    {
        var api = new Fixed(status, body);
        var client = new LoomworkClient(new HttpClient(new ApiErrorCapture { InnerHandler = api }),
            new LoomworkOptions { BaseUrl = "https://api.example.test", Token = "cms_read_x" });
        return (new FormSubmitter(client, NullLogger<FormSubmitter>.Instance), api);
    }

    [Fact]
    public async Task Passes_the_turnstile_token_and_returns_the_ending()
    {
        var (submitter, api) = Submitter(202, """{ "data": { "received": true, "ending": { "id": "e", "title": "Thanks", "message": "Soon", "redirect_url": null } } }""");
        var outcome = await submitter.SubmitAsync("contact", new FormAnswersSubmission
        {
            Answers = new JsonObject { ["email"] = "a@b.co" }, TurnstileToken = "tok", StartedToken = "st", Website = "",
        }, CancellationToken.None);
        Assert.True(outcome.Ok);
        Assert.Equal("Thanks", outcome.Ending!.Title);
        var sent = JsonNode.Parse(api.Sent!)!;
        Assert.Equal("tok", (string?)sent["turnstile_token"]);
        Assert.Equal("st", (string?)sent["started_token"]);
        Assert.Equal("a@b.co", (string?)sent["answers"]!["email"]);
    }

    [Fact]
    public async Task Passes_on_the_visitor_address_and_browser()
    {
        var (submitter, api) = Submitter(202, """{ "data": { "received": true } }""");
        await submitter.SubmitAsync("contact", new FormAnswersSubmission { Answers = new JsonObject { ["email"] = "a@b.co" } },
            new FormVisitor("203.0.113.9", "Mozilla/5.0 Firefox/128.0"), CancellationToken.None);
        Assert.Equal("203.0.113.9", api.Request!.Headers.GetValues("X-Loomwork-Visitor-IP").Single());
        Assert.Equal("203.0.113.9", api.Request.Headers.GetValues("X-Forwarded-For").Single());
        Assert.Equal("Mozilla/5.0 Firefox/128.0", api.Request.Headers.GetValues("X-Loomwork-Visitor-User-Agent").Single());
    }

    [Fact]
    public void Reads_the_visitor_from_the_request()
    {
        var ctx = new Microsoft.AspNetCore.Http.DefaultHttpContext();
        ctx.Connection.RemoteIpAddress = System.Net.IPAddress.Parse("203.0.113.9");
        ctx.Request.Headers["X-Forwarded-For"] = "198.51.100.4, 10.0.0.1";
        ctx.Request.Headers.UserAgent = "Mozilla/5.0 Safari/18";
        Assert.Equal(new FormVisitor("203.0.113.9", "Mozilla/5.0 Safari/18"), FormSubmitter.VisitorOf(ctx));
        Assert.Equal(new FormVisitor(null, null), FormSubmitter.VisitorOf(new Microsoft.AspNetCore.Http.DefaultHttpContext()));
    }

    [Fact]
    public void Ignores_client_controlled_forwarded_headers_when_remote_is_set()
    {
        var ctx = new Microsoft.AspNetCore.Http.DefaultHttpContext();
        ctx.Connection.RemoteIpAddress = System.Net.IPAddress.Parse("203.0.113.9");
        ctx.Request.Headers["CF-Connecting-IP"] = "198.51.100.1";
        ctx.Request.Headers["X-Forwarded-For"] = "198.51.100.2";
        Assert.Equal("203.0.113.9", FormSubmitter.VisitorOf(ctx).Ip);
    }

    [Fact]
    public async Task Maps_422_field_errors_from_the_response_body()
    {
        var (submitter, _) = Submitter(422, """{ "code": "VALIDATION_ERROR", "message": "Invalid", "details": { "errors": { "email": ["Please enter a valid email address"], "name": "Too long" } } }""");
        var outcome = await submitter.SubmitAsync("contact", new FormSubmission { Email = "x", Message = "y" }, CancellationToken.None);
        Assert.False(outcome.Ok);
        Assert.Equal("Please enter a valid email address", outcome.FieldErrors["email"]);
        Assert.Equal("Too long", outcome.FieldErrors["name"]);
        Assert.Equal(FormSubmitter.FieldsMessage, outcome.Message);
    }

    [Theory]
    [InlineData(403, "TURNSTILE_FAILED", FormSubmitter.TurnstileMessage)]
    [InlineData(409, "FORM_CLOSED", FormSubmitter.ClosedMessage)]
    [InlineData(429, "RATE_LIMITED", FormSubmitter.RateLimitMessage)]
    [InlineData(422, "VALIDATION_ERROR", FormSubmitter.GenericMessage)]
    [InlineData(403, "FORBIDDEN", FormSubmitter.GenericMessage)]
    [InlineData(502, null, FormSubmitter.GenericMessage)]
    public async Task Maps_refusals_to_friendly_messages(int status, string? code, string message)
    {
        var (submitter, _) = Submitter(status, code is null ? "<html>bad gateway</html>" : $$"""{ "code": "{{code}}", "message": "x" }""");
        var outcome = await submitter.SubmitAsync("contact", new FormSubmission { Email = "a@b.co", Message = "y" }, CancellationToken.None);
        Assert.False(outcome.Ok);
        Assert.Equal(message, outcome.Message);
    }

    [Fact]
    public async Task Events_never_throw()
    {
        var (submitter, _) = Submitter(500, "{}");
        await submitter.EventAsync("contact", "view", CancellationToken.None);
    }
}
