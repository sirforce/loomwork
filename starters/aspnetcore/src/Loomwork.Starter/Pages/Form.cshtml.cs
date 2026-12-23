using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Client;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Forms;
using Loomwork.Starter.Rendering;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace Loomwork.Starter.Pages;

/// <summary>
/// /contact (the CMS form "contact") and /forms/{key} (any published form). Forms render on the server one step at a
/// time: each step posts here, is checked with the C# form engine, and the answers so far travel in an encrypted
/// hidden field. The last step sends everything to the CMS forms API with the server-held key, so no key ever
/// reaches the browser. When "contact" isn't published, a built-in name, email and message form is used instead.
/// </summary>
/// <remarks>
/// A form that takes files (LOOMWORK_FORM_FILES=upload, spec 081) posts as multipart: the handler uploads the file
/// of each file field of the step to the CMS first and keeps the upload's object as the answer in the encrypted
/// state. The antiforgery token is checked by the handler itself (not by the framework's filter, which would read
/// the whole body first), after the body has been bounded.
/// </remarks>
[IgnoreAntiforgeryToken]
public sealed partial class FormModel(
    SitePreparer preparer,
    PageShell shell,
    CmsData cms,
    LoomworkClient client,
    FormSubmitter submitter,
    FormStateProtector protector,
    IAntiforgery antiforgery,
    StarterOptions options,
    ILogger<FormModel> log) : PageModel
{
    public const string ContactKey = "contact";
    public string Body { get; private set; } = "";

    private SiteRequest _req = null!;
    private string _key = ContactKey;
    private PublicForm? _form;
    private FormDef _def = new();
    private JsonObject? _contactFields;
    private ContentTypeDef? _contactType;

    private bool IsContact => _key == ContactKey;
    private bool TurnstileOn => options.TurnstileSiteKey is not null && (_form?.Settings.Turnstile ?? true);

    public async Task<IActionResult> OnGetAsync(string? key, CancellationToken ct)
    {
        if (!await LoadAsync(key, ct)) return NotFoundPage();
        if (_form?.Settings.Closed == true) return Closed(_form.Settings.ClosedMessage);

        var hidden = new Dictionary<string, string>();
        foreach (var f in _def.Fields.Where(f => f.Type == "hidden" && f.Source == "query"))
            if (Request.Query[f.Key].ToString() is { Length: > 0 and <= 500 } v) hidden[f.Key] = v;
        var state = new FormState
        {
            Key = _key,
            Hidden = hidden,
            StartedToken = _form?.StartedToken,
            Legacy = _form is null,
        };
        state.Step = FormEngine.FirstStep(_def, state.Answers, hidden) ?? FormEngine.StepsFor(_def).FirstOrDefault()?.Id ?? "all";
        if (_form is not null) await submitter.EventAsync(_key, "view", ct);
        return Show(state, new Dictionary<string, string>(), trackView: true);
    }

    /// <remarks>
    /// No parameters on purpose: binding one (even the route's key) makes the framework read the whole posted form
    /// before this handler runs, and the body must be bounded first (<see cref="ReadBoundedFormAsync"/>).
    /// </remarks>
    public async Task<IActionResult> OnPostAsync()
    {
        var ct = HttpContext.RequestAborted;
        if (!await LoadAsync(RouteData.Values["key"] as string, ct)) return NotFoundPage();
        if (_form?.Settings.Closed == true) return Closed(_form.Settings.ClosedMessage);
        if (await ReadBoundedFormAsync(ct) is not { } form) return TooLarge();
        // Cross-site posts: the antiforgery token (a cookie and a field of the form) is required on every post.
        try { await antiforgery.ValidateRequestAsync(HttpContext); }
        catch (AntiforgeryValidationException) { return BadRequest(); }
        var state = protector.Unprotect(form[FormRenderer.StateField], _key);
        if (state is null)
        {
            // Expired or missing: start again, keeping nothing.
            state = new FormState { Key = _key, StartedToken = _form?.StartedToken, Legacy = _form is null };
            state.Step = FormEngine.FirstStep(_def, state.Answers) ?? "all";
            return Show(state, new Dictionary<string, string>(), message: "This form was open for a long time, so it has started again.");
        }
        if (form["website"].ToString() is { Length: > 0 } trap) state.Website = trap;

        var steps = FormEngine.StepsFor(_def);
        var step = steps.FirstOrDefault(s => s.Id == state.Step) ?? steps.FirstOrDefault();
        if (step is null) return NotFoundPage();
        state.Step = step.Id;
        FormRenderer.ReadStep(_def, step, form, state.Answers);

        if (form["action"] == "back")
        {
            if (state.History.Count > 0)
            {
                state.Step = state.History[^1];
                state.History.RemoveAt(state.History.Count - 1);
            }
            return Show(state, new Dictionary<string, string>());
        }

        // Files first: a file of this step is uploaded and its object becomes the answer; a refusal is the field's error.
        var uploadErrors = await UploadStepFilesAsync(step, form, state, ct);

        // Where the site takes no files, a required file field blocks its step: the API refuses the form without it.
        var errors = FormRenderer.SiteErrors(_def, FormEngine.ValidateStep(_def, step.Id, state.Answers, state.Hidden), options.FormFiles)
            .ToDictionary(kv => kv.Key, kv => kv.Value);
        foreach (var (field, text) in uploadErrors) errors[field] = text;
        if (errors.Count > 0) return Show(state, errors);

        if (!state.Started && _form is not null)
        {
            state.Started = true;
            await submitter.EventAsync(_key, "start", ct);
        }

        var next = FormEngine.NextStep(_def, step.Id, state.Answers, state.Hidden);
        if (!next.IsEnd)
        {
            state.History.Add(step.Id);
            state.Step = next.Id!;
            return Show(state, new Dictionary<string, string>());
        }

        // The last step: Turnstile first (a jump can make a step the last one after it was shown without the widget).
        var token = form["cf-turnstile-response"].ToString();
        if (TurnstileOn && token.Length == 0)
            return Show(state, new Dictionary<string, string>(), message: "One more thing: please complete the check below, then send.", forceFinal: true);

        var all = FormEngine.ValidateAnswers(_def, state.Answers, state.Hidden);
        if (!all.Ok) return ShowFirstError(state, all.Errors, null);

        var pageUrl = (_req.PublicUrl.Length > 0 ? _req.PublicUrl : $"{Request.Scheme}://{Request.Host}") + Request.Path;
        SubmitOutcome outcome;
        if (state.Legacy)
        {
            var answers = all.Answers;
            outcome = await submitter.SubmitAsync(_key, new FormSubmission
            {
                Name = Text(answers["name"]),
                Email = Text(answers["email"]) ?? "",
                Message = Text(answers["message"]) ?? "",
                Fields = Text(answers["topic"]) is { } topic ? new Dictionary<string, string> { ["topic"] = topic } : null,
                PageUrl = pageUrl,
                TurnstileToken = token.Length > 0 ? token : null,
                Website = state.Website ?? "",
            }, FormSubmitter.VisitorOf(HttpContext), ct);
        }
        else
        {
            outcome = await submitter.SubmitAsync(_key, new FormAnswersSubmission
            {
                Answers = all.Answers,
                Hidden = state.Hidden.Count > 0 ? state.Hidden : null,
                PageUrl = pageUrl,
                StartedToken = state.StartedToken,
                TurnstileToken = token.Length > 0 ? token : null,
                Website = state.Website ?? "",
            }, FormSubmitter.VisitorOf(HttpContext), ct);
        }

        if (outcome.Ok)
        {
            var ending = outcome.Ending ?? ToEnding(FormEngine.EndingFor(_def, state.Answers, state.Hidden));
            if (ending.RedirectUrl is { } url && HttpUrl().IsMatch(url)) return Redirect(url);
            // Content and button come from the API only: the definition's own hold unfilled {variables}.
            return Ending(ending, outcome.Ending is null ? null : outcome.EndingExtras);
        }
        if (outcome.Closed) return Closed(_form?.Settings.ClosedMessage);
        if (outcome.FieldErrors.Count > 0) return ShowFirstError(state, outcome.FieldErrors, outcome.Message);
        return Show(state, new Dictionary<string, string>(), message: outcome.Message, forceFinal: true);
    }

    // ------------------------------------------------------------------ files (spec 081)

    /// <summary>
    /// Reads the posted form within what this form may send: 256 KB, plus 10 MB for each file field where the site
    /// takes files. A larger Content-Length is refused before anything is read; a body without one (chunked) is
    /// cut off by the server's request limit and by the form reader's own count, whichever is there. Null: too large.
    /// File parts are buffered to disk by the framework beyond 64 KB, not held in memory.
    /// </summary>
    private async Task<IFormCollection?> ReadBoundedFormAsync(CancellationToken ct)
    {
        var limit = FormFileRules.PostLimit(_def, options.FormFiles);
        if (Request.ContentLength > limit) return null;
        if (HttpContext.Features.Get<Microsoft.AspNetCore.Http.Features.IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } max) max.MaxRequestBodySize = limit;
        HttpContext.Features.Set<Microsoft.AspNetCore.Http.Features.IFormFeature>(new Microsoft.AspNetCore.Http.Features.FormFeature(Request, new Microsoft.AspNetCore.Http.Features.FormOptions
        {
            MultipartBodyLengthLimit = limit,
            BufferBodyLengthLimit = limit,
            ValueCountLimit = 1024,
            ValueLengthLimit = (int)FormFileRules.OverheadBytes,
            MultipartHeadersLengthLimit = 16 * 1024,
        }));
        try
        {
            return await Request.ReadFormAsync(ct);
        }
        catch (Exception e) when (e is InvalidDataException or BadHttpRequestException)
        {
            log.LogInformation("A post to form {Form} was refused: {Reason}", _key, e.Message);
            return null;
        }
    }

    /// <summary>A post that was too large: nothing of it was read, so the form starts again and says why.</summary>
    private IActionResult TooLarge()
    {
        Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
        var state = new FormState { Key = _key, StartedToken = _form?.StartedToken, Legacy = _form is null };
        state.Step = FormEngine.FirstStep(_def, state.Answers) ?? "all";
        return Show(state, new Dictionary<string, string>(), message: FormFileRules.PostTooLarge);
    }

    /// <summary>
    /// Uploads the file of each file field of this step that came with the post: one file per field (a second part
    /// under the same name, and any file part under another name, is never read). The upload's object replaces the
    /// field's answer in the state; without a new file the answer of an earlier post stays. Returns the errors.
    /// Only where the site takes files, and only for a published form (the built-in contact form has no file field).
    /// </summary>
    private async Task<Dictionary<string, string>> UploadStepFilesAsync(FormStep step, IFormCollection form, FormState state, CancellationToken ct)
    {
        var errors = new Dictionary<string, string>();
        if (options.FormFiles != FormFiles.Upload || _form is null) return errors;
        var visible = FormEngine.VisibleFields(_def, state.Answers, state.Hidden).Select(f => f.Key).ToHashSet();
        foreach (var key in step.Fields)
        {
            if (_def.Field(key) is not { Type: "file" } || !visible.Contains(key)) continue;
            var file = form.Files.GetFile(FormRenderer.FieldPrefix + key);
            if (file is null || file.Length == 0) continue;
            if (file.Length > FormFileRules.MaxFileBytes)
            {
                errors[key] = FormFileRules.TooLarge;
                continue;
            }
            var name = Path.GetFileName(file.FileName.Replace('\\', '/'));
            if (name.Length is 0 or > 200) name = name.Length == 0 ? "file" : name[^200..];
            await using var stream = file.OpenReadStream();
            var outcome = await submitter.UploadAsync(_key, key, stream, name, FormSubmitter.VisitorOf(HttpContext), ct);
            if (outcome.Upload is { } upload) state.Answers[key] = FormFileRules.Answer(upload);
            else errors[key] = outcome.Error ?? FormFileRules.Failed;
        }
        return errors;
    }

    // ------------------------------------------------------------------ loading

    private async Task<bool> LoadAsync(string? key, CancellationToken ct)
    {
        _key = key ?? ContactKey;
        // Never output-cache: every response carries its own antiforgery token and form state.
        HttpContext.Items[CmsCachePolicy.NoStoreKey] = true;
        Response.Headers.CacheControl = "no-store";
        _req = await preparer.PrepareAsync(HttpContext, Request.Path, ct);
        if (!FormKey().IsMatch(_key)) return false;

        if (IsContact) await LoadContactPageAsync(ct);
        try
        {
            _form = await client.Forms.GetOrNullAsync(_key, ct);
        }
        catch (Exception e) when (e is LoomworkException or HttpRequestException)
        {
            log.LogWarning(e, "Couldn't load form {Form}", _key);
        }
        if (_form is not null) _def = FormDef.Parse(_form.Definition);
        else if (IsContact) _def = BuiltInContact(_contactFields);
        else return false;
        return true;
    }

    /// <summary>The CMS contact page (details, map, sections) that the form is shown in, if there is one.</summary>
    private async Task LoadContactPageAsync(CancellationToken ct)
    {
        var entry = _req.Routes.Find("/contact") is { Kind: RouteKind.Page } e ? e
            : _req.Routes.Entries.FirstOrDefault(x => x is { Kind: RouteKind.Page, TypeKey: "contact-page" });
        if (entry is null) return;
        var page = await cms.PageAsync(entry.TypeKey, entry.Slug, _req.Locale, ct);
        if (page is null || CmsData.ToNode(page.Fields) is not JsonObject fields) return;
        _contactType = _req.Schema.PageType(entry.TypeKey);
        await ReferenceExpander.ExpandAsync(fields, _contactType?.Fields ?? FieldInference.Infer(fields), _contactType,
            new ApiReferenceSource(cms, _req.Schema, _req.Routes, _req.Locale), ct);
        _contactFields = fields;
        shell.Seo = page.Seo;
        HttpContext.Tag($"page:{entry.Slug}");
    }

    /// <summary>The fallback contact form (spec 052 body): name, email, message, and a topic when the CMS page lists topics.</summary>
    public static FormDef BuiltInContact(JsonObject? contactPage)
    {
        var fields = new List<FormField>
        {
            new() { Key = "name", Type = "short_text", Label = "Name", Validation = new FormValidation { MaxLength = 200 } },
            new() { Key = "email", Type = "email", Label = "Email", Required = true },
        };
        var topics = contactPage?["form_topics"] switch
        {
            JsonArray a => a.Select(x => Html.Str(x)).OfType<string>().ToList(),
            JsonValue v when Html.Str(v) is { } s => s.Split([',', '\n'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList(),
            _ => [],
        };
        if (topics.Count > 0)
            fields.Add(new FormField { Key = "topic", Type = "dropdown", Label = "Topic", Options = topics.Select(t => new FormOption(t, t)).ToList() });
        fields.Add(new FormField { Key = "message", Type = "long_text", Label = "Message", Required = true, Validation = new FormValidation { MinLength = 1, MaxLength = 5000 } });
        return new FormDef { Layout = "single", Fields = fields };
    }

    // ------------------------------------------------------------------ rendering

    /// <summary>
    /// Shows errors on the first step that has one of them. The summary lists every error, also those of fields with
    /// no control (a file field, a hidden field, the API's own keys), so none is ever silent.
    /// </summary>
    private IActionResult ShowFirstError(FormState state, IReadOnlyDictionary<string, string> raw, string? message)
    {
        var errors = FormRenderer.SiteErrors(_def, raw, options.FormFiles);
        var path = FormEngine.PathFor(_def, state.Answers, state.Hidden).Steps;
        var steps = FormEngine.StepsFor(_def);
        var target = path.Select(id => steps.First(s => s.Id == id)).FirstOrDefault(s => s.Fields.Any(errors.ContainsKey));
        if (target is not null && target.Id != state.Step)
        {
            var at = state.History.IndexOf(target.Id);
            if (at >= 0) state.History.RemoveRange(at, state.History.Count - at);
            state.Step = target.Id;
        }
        // "Please check the highlighted answers" only when an answer is highlighted.
        if (message == FormSubmitter.FieldsMessage && !errors.Keys.Any(k => FormRenderer.HasControl(_def.Field(k), options.FormFiles))) message = null;
        return Show(state, errors, message: message);
    }

    private IActionResult Show(FormState state, IReadOnlyDictionary<string, string> errors, string? message = null, bool trackView = false, bool forceFinal = false)
    {
        var steps = FormEngine.StepsFor(_def);
        var step = steps.FirstOrDefault(s => s.Id == state.Step) ?? steps.FirstOrDefault() ?? new FormStep("all", []);
        var path = FormEngine.PathFor(_def, state.Answers, state.Hidden).Steps;
        var number = state.History.Count + 1;
        var count = Math.Max(path.Count, number);
        var isFinal = forceFinal || FormEngine.NextStep(_def, step.Id, state.Answers, state.Hidden).IsEnd;
        var tokens = antiforgery.GetAndStoreTokens(HttpContext);
        var html = FormRenderer.Render(_def, step, state.Answers, state.Hidden, errors, new FormRenderOptions
        {
            FormKey = _key,
            Action = Request.Path,
            State = protector.Protect(state),
            AntiforgeryField = tokens.FormFieldName,
            AntiforgeryToken = tokens.RequestToken,
            StepNumber = number,
            StepCount = count,
            IsFinal = isFinal,
            ShowBack = state.History.Count > 0,
            TurnstileSiteKey = TurnstileOn ? options.TurnstileSiteKey : null,
            Message = message,
            TrackView = trackView,
            Demo = options.Demo,
            Files = options.FormFiles,
            SubmitLabel = IsContact ? "Send message" : "Submit",
        });
        return Wrap(html);
    }

    private IActionResult Ending(FormEnding ending, EndingExtras? extras)
    {
        var sb = new StringBuilder($"<div class=\"lw-form__ending\" role=\"status\" tabindex=\"-1\" autofocus data-track=\"form_submit\" data-track-form=\"{Html.E(_key)}\">");
        sb.Append($"<h2>{Html.E(ending.Title ?? FormEngine.DefaultEnding.Title)}</h2>");
        // Title, then the rich content (else the plain message), then the button. The button is a call to action
        // like any other in the content: a path gets the locale prefix, and on demos a made-up host leads to /demo.
        sb.Append(EndingExtras.Html(ending.Message ?? FormEngine.DefaultEnding.Message, extras, _req.Ctx.ActionHref));
        if (options.Demo) sb.Append("<p class=\"demo-note\" role=\"note\">This is a demo site, so your message went to the Loomwork team, not the fictitious business.</p>");
        sb.Append($"<p><a href=\"{_req.Ctx.Href("/")}\">{Html.E(_req.Ctx.T("back_home"))}</a></p></div>");
        return Wrap(sb.ToString());
    }

    private IActionResult Closed(string? closedMessage) =>
        Wrap($"<div class=\"lw-form__closed\" role=\"status\"><p>{Html.E(closedMessage ?? FormSubmitter.ClosedMessage)}</p></div>");

    private IActionResult NotFoundPage()
    {
        Response.StatusCode = StatusCodes.Status404NotFound;
        shell.Seo = SeoDefaults.For(_req.Site, _req.PublicUrl, "", Request.Path, _req.Ctx.T("not_found"), null, _req.Locale) with
            { Robots = "noindex", Canonical = null, Alternates = null };
        Body = $"<article class=\"page page--not-found\"><header class=\"hero hero--plain\"><div class=\"container hero__inner\"><div class=\"hero__text\">" +
               $"<h1>{Html.E(_req.Ctx.T("not_found"))}</h1><p class=\"hero__lead\">{Html.E(_req.Ctx.T("not_found_text"))}</p></div></div></header></article>";
        return Page();
    }

    /// <summary>Puts the form in the CMS contact page's form slot, or in a page of its own.</summary>
    private IActionResult Wrap(string formHtml)
    {
        var title = _form?.Name ?? (IsContact ? _req.Ctx.T("contact") : Html.Humanize(_key));
        if (IsContact && _contactFields is not null)
        {
            var ctx = new RenderContext
            {
                Schema = _req.Schema, Images = _req.Ctx.Images, Locale = _req.Locale, LocalePrefix = _req.Ctx.LocalePrefix,
                Demo = options.Demo, ContactFormHtml = formHtml,
            };
            var html = PageRenderer.Render((JsonObject)_contactFields.DeepClone(), _contactType, title, ctx);
            if (!html.Contains(formHtml, StringComparison.Ordinal))
                html = html.Replace("</article>", $"<section class=\"section\"><div class=\"container measure\">{formHtml}</div></section></article>");
            Body = html;
        }
        else
        {
            Body = $"<article class=\"page page--form\"><header class=\"hero hero--plain\"><div class=\"container hero__inner\"><div class=\"hero__text\">" +
                   $"<h1>{Html.E(title)}</h1></div></div></header><section class=\"section\"><div class=\"container measure\">{formHtml}</div></section></article>";
        }
        shell.Seo ??= SeoDefaults.For(_req.Site, _req.PublicUrl, "", Request.Path, title, null, _req.Locale);
        return Page();
    }

    private static FormEnding ToEnding(EndingDef e) => new(e.Id, e.Title, e.Message, e.RedirectUrl);

    private static string? Text(JsonNode? n) => n is null ? null : Js.String(n);

    [GeneratedRegex("^[a-z0-9-]{1,40}$")] private static partial Regex FormKey();
    [GeneratedRegex(@"^https?://[^\s]+$", RegexOptions.IgnoreCase)] private static partial Regex HttpUrl();
}
