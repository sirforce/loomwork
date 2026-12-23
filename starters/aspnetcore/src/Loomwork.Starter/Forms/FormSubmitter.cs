using System.Text.Json;
using System.Text.Json.Nodes;
using Loomwork.Client;

namespace Loomwork.Starter.Forms;

/// <summary>
/// Keeps the body of failed API responses for the caller that asked for it, so a 422 can be turned into field
/// errors. <see cref="LoomworkException"/> carries only the status, code and message; this handler sits in the
/// LoomworkClient's HTTP pipeline and copies the body into the current <see cref="Capture"/>.
/// </summary>
public sealed class ApiErrorCapture : DelegatingHandler
{
    private static readonly AsyncLocal<Box?> Current = new();

    private sealed class Box
    {
        public string? Body;
    }

    /// <summary>Start capturing for the current async flow; read <see cref="Capture.Body"/> after the call.</summary>
    public static Capture Begin()
    {
        var box = new Box();
        Current.Value = box;
        return new Capture(box);
    }

    public sealed class Capture : IDisposable
    {
        private readonly Box _box;
        internal Capture(object box) => _box = (Box)box;
        public string? Body => _box.Body;
        public void Dispose() => Current.Value = null;
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var res = await base.SendAsync(request, ct);
        if (!res.IsSuccessStatusCode && Current.Value is { } box)
        {
            await res.Content.LoadIntoBufferAsync();
            box.Body = await res.Content.ReadAsStringAsync(ct);
        }
        return res;
    }
}

/// <summary>The result of sending a form: an ending, or what went wrong in words a visitor understands.</summary>
public sealed record SubmitOutcome
{
    public bool Ok { get; init; }
    public FormEnding? Ending { get; init; }
    /// <summary>The ending's rich content and button (spec 080), cleaned; null when the API sent neither.</summary>
    public EndingExtras? EndingExtras { get; init; }
    public IReadOnlyDictionary<string, string> FieldErrors { get; init; } = new Dictionary<string, string>();
    public string? Message { get; init; }
    public string? Code { get; init; }
    public bool TurnstileFailed => Code == "TURNSTILE_FAILED";
    public bool Closed => Code == "FORM_CLOSED";
}

/// <summary>Sends submissions through the CMS forms API with the server-held read key and maps its errors.</summary>
public sealed class FormSubmitter(LoomworkClient client, ILogger<FormSubmitter> log)
{
    public const string TurnstileMessage = "We couldn't confirm that you're not a robot. Please complete the check below and send again.";
    public const string ClosedMessage = "This form is closed and isn't taking responses at the moment.";
    public const string RateLimitMessage = "Too many messages have been sent from your connection. Please wait a few minutes and try again.";
    public const string FieldsMessage = "Please check the highlighted answers.";
    public const string GenericMessage = "Your message couldn't be sent just now. Please try again in a few minutes.";

    public Task<SubmitOutcome> SubmitAsync(string key, FormAnswersSubmission body, CancellationToken ct) =>
        SubmitAsync(key, body, null, ct);

    public Task<SubmitOutcome> SubmitAsync(string key, FormSubmission body, CancellationToken ct) =>
        SubmitAsync(key, body, null, ct);

    /// <summary>Sends the answers for <paramref name="visitor"/>: the API rate-limits and records them, not this server.</summary>
    public Task<SubmitOutcome> SubmitAsync(string key, FormAnswersSubmission body, FormVisitor? visitor, CancellationToken ct) =>
        Send(() => client.Forms.SubmitAsync(key, body, visitor, ct));

    public Task<SubmitOutcome> SubmitAsync(string key, FormSubmission body, FormVisitor? visitor, CancellationToken ct) =>
        Send(() => client.Forms.SubmitAsync(key, body, visitor, ct));

    /// <summary>The visitor behind a request: IP from <see cref="Security.VisitorIp"/> and their browser.</summary>
    public static FormVisitor VisitorOf(HttpContext ctx)
    {
        var options = ctx.RequestServices?.GetService<Cms.StarterOptions>() ?? new Cms.StarterOptions();
        var forward = Security.VisitorIp.ForwardHeaders(ctx, options);
        return new FormVisitor(forward.GetValueOrDefault(Security.VisitorIp.HeaderName) ?? forward.GetValueOrDefault("X-Forwarded-For"),
            forward.GetValueOrDefault("User-Agent"));
    }

    /// <summary>Records a view or a start; failures are logged and never shown.</summary>
    public async Task EventAsync(string key, string type, CancellationToken ct)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(3));
        try { await client.Forms.EventAsync(key, type, cts.Token); }
        catch (Exception e) when (e is LoomworkException or HttpRequestException or OperationCanceledException)
        {
            log.LogDebug(e, "Form event {Type} for {Form} not recorded", type, key);
        }
    }

    /// <summary>
    /// Sends one file of a file field to the CMS (spec 081) with the server-held key and the visitor's address (the
    /// API limits uploads per visitor). The answer is the upload's object, or the words to show at the field: the
    /// API's own for a file it refuses for its size or type, and plain ones for everything else. Never internals.
    /// </summary>
    public async Task<UploadOutcome> UploadAsync(string key, string field, Stream file, string fileName, FormVisitor? visitor, CancellationToken ct)
    {
        using var capture = ApiErrorCapture.Begin();
        try
        {
            return new UploadOutcome(await client.Forms.UploadFileAsync(key, field, file, fileName, visitor, ct), null);
        }
        catch (LoomworkException e)
        {
            if (e.Status >= 500) log.LogWarning("Form upload failed: {Status} {Code}", e.Status, e.Code);
            return new UploadOutcome(null, UploadError(e.Status, capture.Body));
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException or IOException)
        {
            log.LogWarning(e, "Form upload failed");
            return new UploadOutcome(null, FormFileRules.Failed);
        }
    }

    /// <summary>The words for an upload the API refused: its message about the file for 413 and 422, else the site's.</summary>
    public static string UploadError(int status, string? body) => status switch
    {
        413 => FieldErrorsFrom(body).GetValueOrDefault("file") ?? FormFileRules.TooLarge,
        400 or 422 => FieldErrorsFrom(body).GetValueOrDefault("file") ?? FormFileRules.WrongType,
        429 => FormFileRules.TooMany,
        _ => FormFileRules.Failed,
    };

    private async Task<SubmitOutcome> Send(Func<Task<FormReceipt>> call)
    {
        using var capture = ApiErrorCapture.Begin();
        try
        {
            var receipt = await call();
            return new SubmitOutcome { Ok = true, Ending = receipt.Ending, EndingExtras = EndingExtras.From(receipt.Ending) };
        }
        catch (LoomworkException e)
        {
            if (e.Status >= 500) log.LogWarning("Form submission failed: {Status} {Code}", e.Status, e.Code);
            return Map(e.Status, e.Code, e.Message, capture.Body);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            log.LogWarning(e, "Form submission failed");
            return new SubmitOutcome { Message = GenericMessage };
        }
    }

    /// <summary>Maps an API error to field errors and a friendly message.</summary>
    public static SubmitOutcome Map(int status, string? code, string? message, string? body)
    {
        switch (status)
        {
            case 403 when code == "TURNSTILE_FAILED":
                return new SubmitOutcome { Code = code, Message = TurnstileMessage };
            case 409:
                return new SubmitOutcome { Code = code ?? "FORM_CLOSED", Message = ClosedMessage };
            case 429:
                return new SubmitOutcome { Code = code ?? "RATE_LIMITED", Message = RateLimitMessage };
            case 400 or 422:
            {
                var errors = FieldErrorsFrom(body);
                return new SubmitOutcome
                {
                    Code = code ?? "VALIDATION_ERROR",
                    FieldErrors = errors,
                    Message = errors.Count > 0 ? FieldsMessage : GenericMessage,
                };
            }
            default:
                return new SubmitOutcome { Code = code, Message = GenericMessage };
        }
    }

    /// <summary>details.errors: { "field": ["message", …] } (or a single message string per field).</summary>
    public static IReadOnlyDictionary<string, string> FieldErrorsFrom(string? body)
    {
        var errors = new Dictionary<string, string>();
        if (string.IsNullOrWhiteSpace(body)) return errors;
        try
        {
            if (JsonNode.Parse(body)?["details"]?["errors"] is not JsonObject map) return errors;
            foreach (var (field, value) in map)
            {
                var text = value switch
                {
                    JsonArray a => a.Select(x => Js.IsString(x, out var s) ? s : null).FirstOrDefault(s => !string.IsNullOrWhiteSpace(s)),
                    _ when Js.IsString(value, out var s) => s,
                    _ => null,
                };
                if (text is not null) errors[field] = text;
            }
        }
        catch (JsonException) { }
        return errors;
    }
}
