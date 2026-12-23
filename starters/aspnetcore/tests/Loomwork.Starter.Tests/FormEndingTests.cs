using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Client;
using Loomwork.Starter.Forms;
using Loomwork.Starter.Rendering;
using Microsoft.Extensions.Logging.Abstractions;

namespace Loomwork.Starter.Tests;

/// <summary>An ending with rich content and a button (spec 080): what the API sends is cleaned again before it is shown.</summary>
public sealed partial class FormEndingTests
{
    // ---------------------------------------------------------------- the body

    [Fact]
    public void The_body_keeps_the_markup_an_ending_may_hold()
    {
        const string html = "<h3>Next</h3><h4>Soon</h4><p>We reply to <strong>a</strong> <b>b</b> <em>c</em> <i>d</i> <u>e</u><br>ok</p>" +
                            "<ul><li>One</li></ul><ol><li>Two</li></ol><blockquote>Said</blockquote>";
        Assert.Equal(html, SafeHtml.SanitizeEnding(html));
    }

    [Theory]
    [InlineData("<p>ok</p><script>alert(1)</script>", "<p>ok</p>")]
    [InlineData("<p onclick=\"alert(1)\" class=\"x\" id=\"y\" style=\"color:red\">x</p>", "<p>x</p>")]
    [InlineData("<p>a<img src=\"https://cdn.example/a.jpg\" onerror=\"alert(1)\" alt=\"A\">b</p>", "<p>ab</p>")]
    [InlineData("<p>a</p><iframe src=\"https://www.youtube.com/embed/x\"></iframe><embed src=\"x\"><object data=\"x\"></object>", "<p>a</p>")]
    [InlineData("<h1>Big</h1><h2>Also</h2><table><tr><td>cell</td></tr></table>", "BigAlsocell")]
    [InlineData("<style>p{color:red}</style><p>ok</p><svg><script>alert(1)</script></svg>", "<p>ok</p>")]
    [InlineData("<p>open <strong>bold", "<p>open <strong>bold</strong></p>")]
    public void The_body_loses_everything_else(string html, string expected) =>
        Assert.Equal(expected, SafeHtml.SanitizeEnding(html));

    [Theory]
    [InlineData("https://example.org/a?b=1", "<a href=\"https://example.org/a?b=1\" rel=\"noopener noreferrer\">x</a>")]
    [InlineData("http://example.org/", "<a href=\"http://example.org/\" rel=\"noopener noreferrer\">x</a>")]
    [InlineData("/work", "<a href=\"/work\">x</a>")]
    [InlineData("mailto:hello@example.org", "<a href=\"mailto:hello@example.org\">x</a>")]
    [InlineData("tel:+15550100", "<a href=\"tel:+15550100\">x</a>")]
    [InlineData("javascript:alert(1)", "<a>x</a>")]
    [InlineData(" JaVaScRiPt:alert(1)", "<a>x</a>")]
    [InlineData("java\tscript:alert(1)", "<a>x</a>")]
    [InlineData("data:text/html,<b>x</b>", "<a>x</a>")]
    [InlineData("//evil.example", "<a>x</a>")]
    [InlineData("/\\evil.example", "<a>x</a>")]
    [InlineData("/\t/evil.example", "<a>x</a>")]
    [InlineData("#top", "<a>x</a>")]
    [InlineData("work", "<a>x</a>")]
    [InlineData("vbscript:x", "<a>x</a>")]
    public void A_link_keeps_only_an_address_an_ending_may_have(string href, string expected) =>
        Assert.Equal(expected, SafeHtml.SanitizeEnding($"<a href=\"{WebUtility.HtmlEncode(href)}\" target=\"_blank\" onclick=\"x()\" rel=\"opener\">x</a>"));

    [Fact]
    public void A_body_of_ten_thousand_characters_is_kept_whole()
    {
        var body = string.Concat(Enumerable.Repeat("<p>We will reply within two working days.</p>", 250));
        Assert.True(body.Length >= 10_000);
        Assert.Equal(body, SafeHtml.SanitizeEnding(body));
    }

    // ---------------------------------------------------------------- the button

    [Theory]
    [InlineData("https://example.org/work", true)]
    [InlineData("HTTP://example.org", true)]
    [InlineData("/work?x=1#y", true)]
    [InlineData("/", true)]
    [InlineData("javascript:alert(1)", false)]
    [InlineData("//evil.example", false)]
    [InlineData("/\\evil.example", false)]
    [InlineData("/a\nb", false)]
    [InlineData("mailto:a@example.org", false)]
    [InlineData("https://", false)]
    [InlineData("work", false)]
    [InlineData("", false)]
    public void A_button_goes_to_an_http_address_or_a_path_of_this_site(string url, bool ok)
    {
        var extras = EndingExtras.From(new FormEnding("e", "T", "M", null, null, new FormEndingButton("See our work", url)));
        Assert.Equal(ok, extras?.Button is not null);
    }

    [Theory]
    [InlineData("""{ "data": { "received": true } }""")]
    [InlineData("""{ "data": { "received": true, "ending": null } }""")]
    [InlineData("""{ "data": { "received": true, "ending": { "id": "e", "title": "T", "message": "M", "redirect_url": null } } }""")]
    [InlineData("""{ "data": { "received": true, "ending": { "id": "e", "body_html": null, "button": null } } }""")]
    [InlineData("""{ "data": { "received": true, "ending": { "id": "e", "body_html": "", "button": { "label": " ", "url": "/work" } } } }""")]
    [InlineData("""{ "data": { "received": true, "ending": { "id": "e", "body_html": "<script>alert(1)</script>", "button": { "url": "/work" } } } }""")]
    public async Task An_answer_without_usable_content_or_button_gives_nothing(string json) =>
        Assert.Null((await Submit(json)).EndingExtras);

    [Fact]
    public void Content_and_button_are_read_from_the_answer_and_cleaned()
    {
        var extras = EndingExtras.From(new FormEnding("e", "T", "M", null, "<p>Hi <strong>Ada</strong><img src=x onerror=alert(1)></p>", new FormEndingButton("See our work", "/work")));
        Assert.Equal("<p>Hi <strong>Ada</strong></p>", extras!.BodyHtml);
        Assert.Equal(new EndingButton("See our work", "/work"), extras.Button);
    }

    // As the API answers it (renderEnding, pinned by the API's own tests): every allowed tag, a respondent's line
    // breaks as <br>, their markup escaped, and links to another site (with rel), an address, a number and a path.
    private const string FromApi =
        "<p>a <strong>b</strong> <b>c</b> <em>d</em> <i>e</i> <u>f</u><br>g</p><h3>h</h3><h4>i</h4><ul><li>j</li></ul><ol><li>k</li></ol><blockquote><p>l</p></blockquote>" +
        "<p><a href=\"https://example.com/\" rel=\"noopener noreferrer\">m</a> <a href=\"mailto:hello@example.com\">n</a> <a href=\"tel:+15551234567\">o</a> <a href=\"/work\">p</a></p>" +
        "<p>one<br>two<br>&lt;three&gt; &amp; four</p>";

    [Fact]
    public void What_the_api_really_answers_comes_through_unchanged()
    {
        Assert.Equal(FromApi, SafeHtml.SanitizeEnding(FromApi));
        Assert.Equal(FromApi, EndingExtras.From(new FormEnding("e", "T", "M", null, FromApi))!.BodyHtml);
    }

    [Fact]
    public void Escaped_quotes_in_text_are_the_one_difference() =>
        Assert.Equal("<p>O'Brien said \"hi\" &lt;b&gt;</p>", SafeHtml.SanitizeEnding("<p>O&#39;Brien said &quot;hi&quot; &lt;b&gt;</p>"));

    [Fact]
    public void The_ending_shows_the_body_instead_of_the_message_then_the_button()
    {
        var html = EndingExtras.Html("We will reply.", new EndingExtras("<p>Rich</p>", new EndingButton("See <our> work", "https://example.org/w?a=1&b=2")), (_, url) => url!);
        Assert.Equal("<div class=\"lw-ending__body prose\" data-lw-ending-body><p>Rich</p></div>" +
                     "<p class=\"lw-ending__actions\"><a class=\"button button--primary\" data-lw-ending-button href=\"https://example.org/w?a=1&amp;b=2\" rel=\"noopener noreferrer\">See &lt;our&gt; work</a></p>", html);
        Assert.Equal("<p>We will reply.</p>", EndingExtras.Html("We will reply.", null, (_, url) => url!));
        Assert.Equal("<p>We will reply.</p><p class=\"lw-ending__actions\"><a class=\"button button--primary\" data-lw-ending-button href=\"/en/work\">Go</a></p>",
            EndingExtras.Html("We will reply.", new EndingExtras(null, new EndingButton("Go", "/work")), (_, url) => "/en" + url));
    }

    // ---------------------------------------------------------------- the submitter

    private sealed class Fixed(string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.Accepted) { Content = new StringContent(body, Encoding.UTF8, "application/json") });
    }

    private static Task<SubmitOutcome> Submit(string body)
    {
        var client = new LoomworkClient(new HttpClient(new ApiErrorCapture { InnerHandler = new Fixed(body) }),
            new LoomworkOptions { BaseUrl = "https://api.example.test", Token = "cms_read_x" });
        return new FormSubmitter(client, NullLogger<FormSubmitter>.Instance)
            .SubmitAsync("contact", new FormAnswersSubmission { Answers = new JsonObject { ["email"] = "a@b.co" } }, CancellationToken.None);
    }

    [Fact]
    public async Task The_submitter_returns_the_ending_with_its_content_and_button()
    {
        var outcome = await Submit("""
            { "data": { "received": true, "ending": { "id": "e", "title": "Thanks", "message": "Soon", "redirect_url": null,
              "body_html": "<p>Soon, <em>Ada</em></p>", "button": { "label": "Home", "url": "/" } } } }
            """);
        Assert.True(outcome.Ok);
        Assert.Equal("Thanks", outcome.Ending!.Title);
        Assert.Equal("<p>Soon, <em>Ada</em></p>", outcome.EndingExtras!.BodyHtml);
        Assert.Equal(new EndingButton("Home", "/"), outcome.EndingExtras.Button);
    }

    [Fact]
    public async Task An_older_api_gives_the_plain_ending()
    {
        var outcome = await Submit("""{ "data": { "received": true, "ending": { "id": "e", "title": "Thanks", "message": "Soon", "redirect_url": null } } }""");
        Assert.True(outcome.Ok);
        Assert.Equal("Soon", outcome.Ending!.Message);
        Assert.Null(outcome.EndingExtras);
    }

    // ---------------------------------------------------------------- the page, as a browser without JavaScript posts it

    private static string Form(string endings) => $$"""
        { "data": { "key": "hello", "name": "Hello", "started_token": "st-1",
          "settings": { "turnstile": false, "closed": false, "closed_message": null },
          "definition": { "layout": "single",
            "fields": [ { "key": "email", "type": "email", "label": "Email", "required": true } ],
            "endings": {{endings}} } } }
        """;

    private const string PlainEndings = """[ { "id": "e", "title": "Thanks!", "message": "We will reply." } ]""";

    private static string Answer(object? body, object? button, string? redirect = null) => JsonSerializer.Serialize(new
    {
        data = new { received = true, ending = new { id = "e", title = "Thanks, Ada", message = "We will reply.", redirect_url = redirect, body_html = body, button } },
    });

    private static async Task<(HttpResponseMessage Response, string Html)> Send(StubSite site, string endings = PlainEndings)
    {
        site.Api.Forms["hello"] = Form(endings);
        var client = site.Client();
        var page = await client.GetStringAsync("/forms/hello");
        var fields = HiddenInput().Matches(page).ToDictionary(m => m.Groups[1].Value, m => WebUtility.HtmlDecode(m.Groups[2].Value));
        fields["f.email"] = "ada@example.org";
        fields["action"] = "next";
        var res = await client.PostAsync("/forms/hello", new FormUrlEncodedContent(fields));
        return (res, await res.Content.ReadAsStringAsync());
    }

    private static string EndingOf(string page)
    {
        var at = page.IndexOf("<div class=\"lw-form__ending\"", StringComparison.Ordinal);
        Assert.True(at >= 0, "no ending on the page");
        return page[at..page.IndexOf("</section>", at, StringComparison.Ordinal)];
    }

    [Fact]
    public async Task After_the_post_the_page_shows_title_body_and_button()
    {
        await using var site = new StubSite();
        site.Api.OnSubmit = _ => (202, Answer("<p>We will reply to <strong>ada@example.org</strong>.</p><h3>Next</h3><ul><li>A call</li></ul><p><a href=\"https://example.org/x\">Read</a> <a href=\"/work\">Work</a></p>",
            new { label = "See our work", url = "/work" }));
        var (res, page) = await Send(site);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var ending = EndingOf(page);
        Assert.StartsWith("<div class=\"lw-form__ending\" role=\"status\" tabindex=\"-1\" autofocus data-track=\"form_submit\" data-track-form=\"hello\"><h2>Thanks, Ada</h2>" +
                          "<div class=\"lw-ending__body prose\" data-lw-ending-body><p>We will reply to <strong>ada@example.org</strong>.</p><h3>Next</h3><ul><li>A call</li></ul>" +
                          "<p><a href=\"https://example.org/x\" rel=\"noopener noreferrer\">Read</a> <a href=\"/work\">Work</a></p></div>" +
                          "<p class=\"lw-ending__actions\"><a class=\"button button--primary\" data-lw-ending-button href=\"/work\">See our work</a></p>", ending);
        Assert.DoesNotContain("We will reply.</p>", ending); // the plain message is for where rich content cannot be
        Assert.DoesNotContain("name=\"f.email\"", page);
    }

    [Fact]
    public async Task Hostile_content_from_the_api_never_reaches_the_page()
    {
        await using var site = new StubSite();
        site.Api.OnSubmit = _ => (202, Answer(
            "<p onclick=\"alert(1)\">Hello</p><script>alert('s')</script><img src=\"https://evil.example/p.png\" onerror=\"alert(2)\">" +
            "<a href=\"javascript:alert(3)\">one</a><a href=\"//evil.example/x\">two</a><iframe src=\"https://evil.example\"></iframe>",
            new { label = "Go", url = "javascript:alert(4)" }));
        var (_, page) = await Send(site);
        var ending = EndingOf(page);
        Assert.Contains("<div class=\"lw-ending__body prose\" data-lw-ending-body><p>Hello</p><a>one</a><a>two</a></div>", ending);
        foreach (var bad in new[] { "<script", "onclick", "onerror", "<img", "<iframe", "javascript:", "evil.example", "data-lw-ending-button", "alert(" })
            Assert.DoesNotContain(bad, ending);
    }

    [Fact]
    public async Task A_button_to_another_host_without_a_scheme_is_not_shown()
    {
        await using var site = new StubSite();
        site.Api.OnSubmit = _ => (202, Answer(null, new { label = "Go", url = "//evil.example" }));
        var (_, page) = await Send(site);
        var ending = EndingOf(page);
        Assert.Contains("<h2>Thanks, Ada</h2><p>We will reply.</p>", ending);
        Assert.DoesNotContain("evil.example", ending);
        Assert.DoesNotContain("lw-ending__actions", ending);
    }

    [Fact]
    public async Task An_older_api_shows_title_and_message_as_before()
    {
        await using var site = new StubSite();
        site.Api.OnSubmit = _ => (202, """{ "data": { "received": true, "ending": { "id": "e", "title": "Thanks, Ada", "message": "We will reply.", "redirect_url": null } } }""");
        var (_, page) = await Send(site);
        var ending = EndingOf(page);
        Assert.Contains("<h2>Thanks, Ada</h2><p>We will reply.</p>", ending);
        Assert.DoesNotContain("lw-ending__", ending);
    }

    [Fact]
    public async Task Without_an_ending_from_the_api_the_definitions_raw_body_and_button_are_never_shown()
    {
        await using var site = new StubSite();
        site.Api.OnSubmit = _ => (202, """{ "data": { "received": true } }""");
        var (_, page) = await Send(site, """
            [ { "id": "e", "title": "Thanks!", "message": "We will reply.", "body": "<p>Hello {answers.email}</p>", "button": { "label": "Go {answers.email}", "url": "/work" } } ]
            """);
        var ending = EndingOf(page);
        Assert.Contains("<h2>Thanks!</h2><p>We will reply.</p>", ending);
        Assert.DoesNotContain("{answers", ending);
        Assert.DoesNotContain("lw-ending__", ending);
    }

    [Fact]
    public async Task A_body_of_ten_thousand_characters_is_shown_whole_after_the_post()
    {
        var body = string.Concat(Enumerable.Repeat("<p>We will reply within two working days.</p>", 250));
        await using var site = new StubSite();
        site.Api.OnSubmit = _ => (202, Answer(body, null));
        var (res, page) = await Send(site);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Contains($"<div class=\"lw-ending__body prose\" data-lw-ending-body>{body}</div>", EndingOf(page));
        Assert.False(res.Headers.Contains("Set-Cookie") && res.Headers.GetValues("Set-Cookie").Any(c => c.Length > 4000));
    }

    [Fact]
    public async Task A_redirect_still_wins_over_content_and_button()
    {
        await using var site = new StubSite();
        site.Api.OnSubmit = _ => (202, Answer("<p>Not shown</p>", new { label = "Go", url = "/work" }, "https://example.org/thanks"));
        var (res, _) = await Send(site);
        Assert.Equal(HttpStatusCode.Redirect, res.StatusCode);
        Assert.Equal("https://example.org/thanks", res.Headers.Location!.ToString());
    }

    [Fact]
    public async Task On_a_demo_the_button_to_a_made_up_host_leads_to_the_demo_notice()
    {
        await using var site = new StubSite(("LOOMWORK_DEMO", "true"));
        site.Api.OnSubmit = _ => (202, Answer("<p>Hi</p>", new { label = "Visit us", url = "https://northlight.example/work" }));
        var (_, page) = await Send(site);
        var ending = EndingOf(page);
        Assert.Contains("<a class=\"button button--primary\" data-lw-ending-button href=\"/demo\">Visit us</a>", ending);
        Assert.Contains("class=\"demo-note\"", ending);
    }

    // ---------------------------------------------------------------- step 2: an ending on a page of the site

    private static string AnswerWithPage(object? page, string? redirect = null) => JsonSerializer.Serialize(new
    {
        data = new { received = true, ending = new { id = "e", title = "Thanks, Ada", message = "We will reply.", redirect_url = redirect, body_html = "<p>Rich</p>", button = new { label = "Go", url = "/work" }, page } },
    });

    [Theory]
    [InlineData("/", true)]
    [InlineData("/thank-you", true)]
    [InlineData("/fr/merci/", true)]
    [InlineData("/a?b=c#d", true)]
    [InlineData("//evil.example", false)]
    [InlineData("/\\evil.example", false)]
    [InlineData("https://evil.example/", false)]
    [InlineData("javascript:alert(1)", false)]
    [InlineData("/thank\nyou", false)]
    [InlineData("/thank you", false)]
    [InlineData("/a\tb", false)]
    [InlineData("thank-you", false)]
    [InlineData(" /thank-you", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void A_page_path_starts_with_one_slash_and_holds_no_whitespace(string? path, bool ok)
    {
        Assert.Equal(ok, SafeHtml.IsEndingPagePath(path));
        Assert.Equal(ok, EndingExtras.From(null, null, null, path is null ? null : new EndingPage(path, "T"))?.Page is not null);
    }

    [Fact]
    public void A_page_path_of_more_than_two_thousand_characters_is_refused() =>
        Assert.False(SafeHtml.IsEndingPagePath("/" + new string('a', 2000)));

    [Fact]
    public void The_ending_in_place_ends_with_a_link_to_its_page()
    {
        var html = EndingExtras.Html("M", new EndingExtras("<p>Rich</p>", new EndingButton("Go", "/work"), new EndingPage("/a?b=1&c=2", "Fish & <chips>")), (_, url) => url!);
        Assert.EndsWith("<p class=\"lw-ending__continue\"><a data-lw-ending-continue href=\"/a?b=1&amp;c=2\">Continue to Fish &amp; &lt;chips&gt;</a></p>", html);
        Assert.EndsWith("<a data-lw-ending-continue href=\"/a\">Continue</a></p>", EndingExtras.Html("M", new EndingExtras(null, null, new EndingPage("/a", "")), (_, url) => url!));
        // checked again where it is written
        Assert.Equal("<p>M</p>", EndingExtras.Html("M", new EndingExtras(null, null, new EndingPage("//evil.example", "T")), (_, url) => url!));
    }

    [Fact]
    public async Task After_the_post_the_ending_is_shown_in_place_with_a_link_to_its_page()
    {
        await using var site = new StubSite();
        site.Api.OnSubmit = _ => (202, AnswerWithPage(new { path = "/thank-you", title = "Thank you" }));
        var (res, page) = await Send(site);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var ending = EndingOf(page);
        Assert.Contains("<h2>Thanks, Ada</h2><div class=\"lw-ending__body prose\" data-lw-ending-body><p>Rich</p></div>", ending);
        Assert.Contains("<p class=\"lw-ending__continue\"><a data-lw-ending-continue href=\"/thank-you\">Continue to Thank you</a></p>", ending);
        // nothing is carried to the page: no cookie is set for it
        Assert.False(res.Headers.TryGetValues("Set-Cookie", out var cookies) && cookies.Any(c => c.Contains("thank-you", StringComparison.OrdinalIgnoreCase)));
    }

    [Theory]
    [InlineData("//evil.example")]
    [InlineData("/\\evil.example")]
    [InlineData("https://evil.example/")]
    [InlineData("javascript:alert(1)")]
    [InlineData("/thank\nyou")]
    public async Task A_page_that_may_not_be_followed_is_not_linked(string path)
    {
        await using var site = new StubSite();
        site.Api.OnSubmit = _ => (202, AnswerWithPage(new { path, title = "T" }));
        var (_, page) = await Send(site);
        var ending = EndingOf(page);
        Assert.DoesNotContain("lw-ending__continue", ending);
        Assert.DoesNotContain("evil.example", ending);
        Assert.Contains("<p>Rich</p>", ending);
    }

    [Theory]
    [InlineData("""{ "data": { "received": true, "ending": { "id": "e", "title": "T", "message": "M", "redirect_url": null, "body_html": "<p>Rich</p>", "button": null, "page": null } } }""")]
    [InlineData("""{ "data": { "received": true, "ending": { "id": "e", "title": "T", "message": "M", "redirect_url": null, "body_html": "<p>Rich</p>", "button": null } } }""")]
    [InlineData("""{ "data": { "received": true, "ending": { "id": "e", "title": "T", "message": "M", "redirect_url": null, "body_html": "<p>Rich</p>", "button": null, "page": { "title": "T" } } } }""")]
    public async Task A_null_page_or_an_older_api_gives_no_page(string json) =>
        Assert.Null((await Submit(json)).EndingExtras!.Page);

    [Fact]
    public async Task A_redirect_still_wins_over_a_page()
    {
        await using var site = new StubSite();
        site.Api.OnSubmit = _ => (202, AnswerWithPage(new { path = "/thank-you", title = "Thank you" }, "https://example.org/thanks"));
        var (res, _) = await Send(site);
        Assert.Equal(HttpStatusCode.Redirect, res.StatusCode);
        Assert.Equal("https://example.org/thanks", res.Headers.Location!.ToString());
    }

    [GeneratedRegex("<input type=\"hidden\" name=\"([^\"]+)\" value=\"([^\"]*)\"")] private static partial Regex HiddenInput();
}
