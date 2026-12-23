using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Forms;

/// <summary>Everything about one rendering of a form step besides the definition and answers.</summary>
public sealed record FormRenderOptions
{
    public required string FormKey { get; init; }
    public required string Action { get; init; }
    public required string State { get; init; }
    public string AntiforgeryField { get; init; } = "__RequestVerificationToken";
    public string? AntiforgeryToken { get; init; }
    public int StepNumber { get; init; } = 1;
    public int StepCount { get; init; } = 1;
    public bool IsFinal { get; init; } = true;
    public bool ShowBack { get; init; }
    /// <summary>Set on the final step when Turnstile is on: renders the widget.</summary>
    public string? TurnstileSiteKey { get; init; }
    /// <summary>A message about the whole form (Turnstile failed, rate limit, …), shown above the fields.</summary>
    public string? Message { get; init; }
    /// <summary>True on the first rendering (GET): analytics records a form view.</summary>
    public bool TrackView { get; init; }
    public bool Demo { get; init; }
    /// <summary>
    /// What file fields do (LOOMWORK_FORM_FILES): a note (off), a file picker for demonstration whose file is never
    /// sent (demo), or a file input whose file the page's post handler uploads (upload).
    /// </summary>
    public FormFiles Files { get; init; }
    public string SubmitLabel { get; init; } = "Send";
}

/// <summary>
/// Renders one step of a Loomwork form as accessible, native HTML controls: labels, help and error text linked with
/// aria-describedby, an error summary that links to each field, fieldsets for groups, progress, Back and Next.
/// Everything posts to the site's own server; the API key never reaches the browser.
/// </summary>
public static class FormRenderer
{
    public const string StateField = "__state";
    public const string FieldPrefix = "f.";

    /// <summary>
    /// The note, and the error, of a required file field: this site cannot take files, so nobody can answer it here
    /// and the form cannot be sent.
    /// </summary>
    public const string FileBlocked = "This form asks for a file, and this site cannot take files. It cannot be sent from here.";

    /// <summary>
    /// Demonstration mode (LOOMWORK_DEMO_FILES=true): a file field shows a real file picker. The input has no name and
    /// the form is not multipart, so a browser never posts the file; <see cref="ReadStep"/> reads nothing for a file
    /// field either. Nothing is sent to the API for the field.
    /// </summary>
    public const string FileDemoNote = "Demonstration only: the file you choose is not uploaded or kept.";

    /// <summary>A required file field in demonstration mode: the API needs a real upload, so the form still cannot be sent.</summary>
    public const string FileDemoBlocked = "This form requires a file, and this site only demonstrates the file picker. It cannot be sent from here. (The owner of the form can make the field optional.)";

    public static string Id(string key) => "f-" + key;

    /// <summary>Does <see cref="Render"/> put something on the page for this field that an error can link to?</summary>
    private static bool HasAnchor(FormField f) => f.Type is not ("hidden" or "heading" or "section" or "statement");

    /// <summary>
    /// Does this field have a control a visitor can correct? (A file field has one only where the site takes files;
    /// otherwise it is a note.)
    /// </summary>
    public static bool HasControl(FormField? f, FormFiles files = FormFiles.Off) =>
        f is not null && HasAnchor(f) && f.Type != "calculation" && (f.Type != "file" || files == FormFiles.Upload);

    /// <summary>
    /// Errors as this site shows them. Where the site does not take files, one on a file field means the form cannot
    /// be sent here, and says so; where it does, the error is the field's own (required, or why the upload failed).
    /// </summary>
    public static IReadOnlyDictionary<string, string> SiteErrors(FormDef def, IReadOnlyDictionary<string, string> errors, FormFiles files = FormFiles.Off) =>
        files == FormFiles.Upload
            ? errors
            : errors.ToDictionary(kv => kv.Key, kv => def.Field(kv.Key)?.Type == "file" ? (files == FormFiles.Demo ? FileDemoBlocked : FileBlocked) : kv.Value);

    /// <summary>The id of the element an error links to: the input, or the first control of a group.</summary>
    public static string FocusId(FormField f) => f.Type switch
    {
        "single_choice" or "multi_choice" or "yes_no" or "rating" or "nps" or "scale" => Id(f.Key) + "-0",
        "name" => Id(f.Key) + "-first",
        "address" => Id(f.Key) + "-" + (f.Parts ?? FormEngine.AddressParts).First(),
        _ => Id(f.Key),
    };

    /// <summary>
    /// A step's fields, plus calculation fields that no step lists (steps never include them), placed after the
    /// field they follow in the definition, so totals show up next to what they're calculated from.
    /// </summary>
    public static IReadOnlyList<FormField> FieldsOf(FormDef def, FormStep step)
    {
        var placed = (def.Steps ?? []).SelectMany(s => s.Fields).ToHashSet();
        var list = step.Fields.Select(def.Field).OfType<FormField>().ToList();
        string? previous = null;
        foreach (var f in def.Fields)
        {
            if (f.Type == "calculation" && !placed.Contains(f.Key) && previous is not null && step.Fields.Contains(previous))
            {
                var at = list.FindIndex(x => x.Key == previous);
                var insert = at + 1;
                while (insert < list.Count && list[insert].Type == "calculation") insert++;
                list.Insert(insert, f);
                continue;
            }
            if (f.Type is not ("hidden" or "calculation")) previous = f.Key;
        }
        return list;
    }

    public static string LabelOf(FormField f) => f.Label ?? Html.Humanize(f.Key);

    public static string Render(FormDef def, FormStep step, JsonObject answers, IReadOnlyDictionary<string, string>? hidden,
        IReadOnlyDictionary<string, string> errors, FormRenderOptions o)
    {
        var sb = new StringBuilder();
        var visible = FormEngine.VisibleFields(def, answers, hidden).Select(f => f.Key).ToHashSet();
        var fields = FieldsOf(def, step).Where(f => visible.Contains(f.Key)).ToList();
        var clean = FormEngine.CleanAnswers(def, answers, hidden);

        sb.Append($"<form class=\"lw-form\" method=\"post\" action=\"{Html.E(o.Action)}\" novalidate data-form=\"{Html.E(o.FormKey)}\"");
        // A form that takes a file posts as multipart; any other form posts as it always did.
        if (o.Files == FormFiles.Upload && def.Fields.Any(f => f.Type == "file")) sb.Append(" enctype=\"multipart/form-data\"");
        if (o.TrackView) sb.Append($" data-track=\"form_view\" data-track-form=\"{Html.E(o.FormKey)}\"");
        sb.Append('>');

        if (o.Demo)
            sb.Append("<p class=\"demo-note lw-form__demo\" role=\"note\">Demo site: what you send here goes to the Loomwork team, not to the fictitious business.</p>");
        if (o.StepCount > 1)
            sb.Append($"<p class=\"lw-form__progress\">Step {o.StepNumber} of {o.StepCount}</p>");
        if (step.Title is { } title) sb.Append($"<h2 class=\"lw-form__step-title\">{Html.E(title)}</h2>");
        if (step.Description is { } desc) sb.Append($"<p class=\"lw-form__step-desc\">{Html.E(desc)}</p>");

        // Errors of fields on this step link to the field. Any other error (a hidden field, a field of another step, a
        // key the form doesn't have) can be shown nowhere else, so it is listed too, without a link.
        var shownErrors = fields.Where(f => HasAnchor(f) && errors.ContainsKey(f.Key)).ToList();
        var shownKeys = shownErrors.Select(f => f.Key).ToHashSet();
        var otherErrors = errors.Where(kv => !shownKeys.Contains(kv.Key)).ToList();
        var problems = shownErrors.Count + otherErrors.Count;
        if (problems > 0 || o.Message is not null)
        {
            sb.Append("<div class=\"lw-form__errors\" id=\"form-errors\" role=\"alert\" tabindex=\"-1\" autofocus>");
            if (problems > 0)
            {
                sb.Append($"<h2>{(problems == 1 ? "There is a problem" : $"There are {problems} problems")}</h2><ul>");
                foreach (var f in shownErrors)
                    sb.Append($"<li><a href=\"#{FocusId(f)}\">{Html.E(LabelOf(f))}: {Html.E(errors[f.Key])}</a></li>");
                foreach (var (key, text) in otherErrors)
                    sb.Append($"<li>{Html.E(def.Field(key) is { } f ? LabelOf(f) : Html.Humanize(key))}: {Html.E(text)}</li>");
                sb.Append("</ul>");
            }
            if (o.Message is not null) sb.Append($"<p>{Html.E(o.Message)}</p>");
            sb.Append("</div>");
        }

        foreach (var f in fields) Field(sb, f, answers, clean, errors.GetValueOrDefault(f.Key), o);

        // Honeypot: people never see it; bots that fill every field are dropped by the API.
        sb.Append("<div class=\"lw-form__hp\" aria-hidden=\"true\"><label for=\"lw-website\">Leave this empty</label>" +
                  "<input id=\"lw-website\" name=\"website\" type=\"text\" tabindex=\"-1\" autocomplete=\"off\"></div>");

        if (o.IsFinal && o.TurnstileSiteKey is { } siteKey)
        {
            sb.Append($"<div class=\"cf-turnstile\" data-sitekey=\"{Html.E(siteKey)}\" data-theme=\"auto\" data-size=\"flexible\"></div>");
            sb.Append("<script src=\"https://challenges.cloudflare.com/turnstile/v0/api.js\" async defer></script>");
        }

        sb.Append($"<input type=\"hidden\" name=\"{StateField}\" value=\"{Html.E(o.State)}\">");
        if (o.AntiforgeryToken is not null)
            sb.Append($"<input type=\"hidden\" name=\"{Html.E(o.AntiforgeryField)}\" value=\"{Html.E(o.AntiforgeryToken)}\">");

        // Next comes first in the markup, so Enter in a text field continues; CSS shows Back on the left.
        sb.Append("<div class=\"lw-form__nav\">");
        sb.Append($"<button class=\"button button--primary\" type=\"submit\" name=\"action\" value=\"next\">{Html.E(o.IsFinal ? o.SubmitLabel : "Next")}</button>");
        if (o.ShowBack) sb.Append("<button class=\"button button--secondary\" type=\"submit\" name=\"action\" value=\"back\" formnovalidate>Back</button>");
        sb.Append("</div>");
        sb.Append("</form>");
        return sb.ToString();
    }

    private static void Field(StringBuilder sb, FormField f, JsonObject answers, JsonObject clean, string? error, FormRenderOptions o)
    {
        var id = Id(f.Key);
        var name = FieldPrefix + f.Key;
        var label = Html.E(LabelOf(f));
        var req = f.Required ? " <span class=\"lw-form__req\" aria-hidden=\"true\">*</span>" : "";
        var described = new List<string>();
        if (f.Help is not null) described.Add(id + "-help");
        if (error is not null) described.Add(id + "-error");
        var aria = (described.Count > 0 ? $" aria-describedby=\"{string.Join(' ', described)}\"" : "") +
                   (error is not null ? " aria-invalid=\"true\"" : "") + (f.Required ? " aria-required=\"true\"" : "");
        var help = f.Help is null ? "" : $"<p class=\"lw-form__help\" id=\"{id}-help\">{Html.E(f.Help)}</p>";
        var err = error is null ? "" : $"<p class=\"lw-form__error\" id=\"{id}-error\"><span class=\"visually-hidden\">Error: </span>{Html.E(error)}</p>";
        var raw = answers[f.Key];
        var value = Html.E(raw is JsonValue ? Js.String(raw) : "");
        var placeholder = f.Placeholder is null ? "" : $" placeholder=\"{Html.E(f.Placeholder)}\"";
        var width = f.Width is { } w ? $" lw-form__field--{Html.E(w)}" : "";
        var invalid = error is not null ? " lw-form__field--invalid" : "";

        switch (f.Type)
        {
            case "heading":
                sb.Append($"<h2 class=\"lw-form__heading\">{Html.E(f.Text ?? f.Label)}</h2>");
                return;
            case "section":
                sb.Append($"<h3 class=\"lw-form__section\">{Html.E(f.Text ?? f.Label)}</h3>");
                return;
            case "statement":
                if (f.Label is not null && f.Text is not null) sb.Append($"<p class=\"lw-form__statement-title\"><strong>{Html.E(f.Label)}</strong></p>");
                sb.Append($"<div class=\"lw-form__statement\">{FieldRenderer.Paragraphs(f.Text ?? f.Label ?? "")}</div>");
                return;
            case "hidden":
                return;
        }

        sb.Append($"<div class=\"lw-form__field lw-form__field--{Html.E(f.Type)}{width}{invalid}\">");
        switch (f.Type)
        {
            case "long_text":
                sb.Append($"<label for=\"{id}\">{label}{req}</label>{help}{err}");
                sb.Append($"<textarea id=\"{id}\" name=\"{name}\" rows=\"6\"{MaxLength(f, 10000)}{placeholder}{aria}>{value}</textarea>");
                break;
            case "short_text" or "email" or "phone" or "url":
            {
                var (type, auto, mode) = f.Type switch
                {
                    "email" => ("email", AutoComplete(f.Key, "email"), ""),
                    "phone" => ("tel", AutoComplete(f.Key, "tel"), ""),
                    "url" => ("url", AutoComplete(f.Key, "url"), ""),
                    _ => ("text", AutoComplete(f.Key, null), ""),
                };
                var limit = f.Type switch { "email" => 320, "phone" => 40, "url" => 2000, _ => 500 };
                sb.Append($"<label for=\"{id}\">{label}{req}</label>{help}{err}");
                sb.Append($"<input id=\"{id}\" name=\"{name}\" type=\"{type}\" value=\"{value}\"{auto}{mode}{MaxLength(f, limit)}{placeholder}{aria}>");
                break;
            }
            case "number":
            {
                // "decimal": a number pad that still has a decimal point.
                const string mode = "decimal";
                sb.Append($"<label for=\"{id}\">{label}{req}</label>{help}{err}");
                sb.Append($"<input id=\"{id}\" name=\"{name}\" type=\"text\" inputmode=\"{mode}\" value=\"{value}\"{placeholder}{aria}>");
                break;
            }
            case "date" or "time":
                sb.Append($"<label for=\"{id}\">{label}{req}</label>{help}{err}");
                sb.Append($"<input id=\"{id}\" name=\"{name}\" type=\"{f.Type}\" value=\"{value}\"{aria}>");
                break;
            case "dropdown":
                sb.Append($"<label for=\"{id}\">{label}{req}</label>{help}{err}");
                sb.Append($"<select id=\"{id}\" name=\"{name}\"{aria}><option value=\"\">{Html.E(f.Placeholder ?? "Choose…")}</option>");
                foreach (var opt in f.Options ?? [])
                    sb.Append($"<option value=\"{Html.E(opt.Value)}\"{(Js.String(raw) == opt.Value ? " selected" : "")}>{Html.E(opt.Label)}</option>");
                sb.Append("</select>");
                break;
            case "single_choice" or "multi_choice":
            {
                var multi = f.Type == "multi_choice";
                var chosen = raw is JsonArray arr ? arr.Select(x => Js.String(x)).ToHashSet() : [Js.String(raw)];
                Group(sb, f, label, req, help, err, aria, (f.Options ?? []).Select(opt => (opt.Value, opt.Label)).ToList(),
                    multi ? "checkbox" : "radio", chosen.Contains);
                break;
            }
            case "yes_no":
            {
                var current = raw is null ? null : FormEngine.Coerce(f, raw) is { } c && Js.IsBool(c, out var b) ? (b ? "yes" : "no") : null;
                Group(sb, f, label, req, help, err, aria, [("yes", "Yes"), ("no", "No")], "radio", v => v == current);
                break;
            }
            case "rating" or "nps" or "scale":
            {
                var (lo, hi) = f.Type switch { "rating" => (1d, f.Max ?? 5), "nps" => (0d, 10d), _ => (f.Min ?? 1, f.Max ?? 10) };
                var items = new List<(string, string)>();
                for (var n = lo; n <= hi && items.Count < 21; n++)
                {
                    var t = Js.NumberToString(n);
                    items.Add((t, f.Type == "rating" ? $"{t} of {Js.NumberToString(hi)}" : t));
                }
                var current = Js.String(raw);
                var scaleLabels = f.MinLabel is null && f.MaxLabel is null ? "" :
                    $"<p class=\"lw-form__scale-labels\" id=\"{id}-labels\"><span>{Html.E(Js.NumberToString(lo))}: {Html.E(f.MinLabel)}</span> <span>{Html.E(Js.NumberToString(hi))}: {Html.E(f.MaxLabel)}</span></p>";
                Group(sb, f, label, req, help + scaleLabels, err, aria, items, "radio", v => v == current, "lw-form__scale");
                break;
            }
            case "consent":
                sb.Append($"{help}{err}<div class=\"lw-form__check\"><input id=\"{id}\" name=\"{name}\" type=\"checkbox\" value=\"true\"" +
                          $"{(FormEngine.Coerce(f, raw) is { } cv && Js.IsBool(cv, out var yes) && yes ? " checked" : "")}{aria}>" +
                          $"<label for=\"{id}\">{label}{req}</label></div>");
                break;
            case "name":
                Parts(sb, f, label, req, help, err, aria, raw as JsonObject,
                    [("first", "First name", "given-name"), ("last", "Last name", "family-name")]);
                break;
            case "address":
            {
                var labels = new Dictionary<string, (string, string)>
                {
                    ["line1"] = ("Address line 1", "address-line1"), ["line2"] = ("Address line 2 (optional)", "address-line2"),
                    ["city"] = ("Town or city", "address-level2"), ["region"] = ("State, county or region", "address-level1"),
                    ["postal_code"] = ("Postal code", "postal-code"), ["country"] = ("Country", "country-name"),
                };
                var parts = (f.Parts ?? FormEngine.AddressParts).Where(labels.ContainsKey).Select(p => (p, labels[p].Item1, labels[p].Item2)).ToList();
                Parts(sb, f, label, req, help, err, aria, raw as JsonObject, parts);
                break;
            }
            case "calculation":
            {
                var result = clean[f.Key] is { } r ? Js.String(r) : "–";
                sb.Append($"<label for=\"{id}\">{label}</label>{help}");
                sb.Append($"<output id=\"{id}\" class=\"lw-form__output\" aria-live=\"polite\">{Html.E(result)}</output>");
                sb.Append("<p class=\"lw-form__help\">Calculated from your answers.</p>");
                break;
            }
            case "file" when o.Files == FormFiles.Upload:
            {
                // The file travels with the step's post; the page's handler uploads it and keeps the upload's object
                // as the answer (in the protected state). A file that is attached already is named, never linked:
                // its address is an answer for the CMS, not for the page.
                var accept = f.Accept is { Count: > 0 } types ? $" accept=\"{Html.E(string.Join(',', types))}\"" : "";
                var attached = FormFileRules.Attached(answers[f.Key]);
                var says = string.Join(' ', attached is null ? described : [.. described, $"{id}-attached"]);
                sb.Append($"<label for=\"{id}\">{label}{req}</label>{help}{err}");
                sb.Append($"<input id=\"{id}\" name=\"{name}\" type=\"file\" data-lw-upload=\"{Html.E(f.Key)}\"{accept}" +
                          $"{(says.Length > 0 ? $" aria-describedby=\"{says}\"" : "")}{(error is null ? "" : " aria-invalid=\"true\"")}{(f.Required && attached is null ? " aria-required=\"true\"" : "")}>");
                if (attached is { } file)
                    sb.Append($"<p class=\"lw-form__note\" id=\"{id}-attached\" data-lw-upload-attached>Attached: {Html.E(file.Name)} ({FormFileRules.SizeText(file.Size)}). Choose another file to replace it.</p>");
                break;
            }
            case "file" when o.Files == FormFiles.Demo:
            {
                // Demonstration: a real picker whose file stays in the browser. No name, so the post never carries it.
                // A required one still can't be sent: the API takes only a real upload.
                var accept = f.Accept is { Count: > 0 } types ? $" accept=\"{Html.E(string.Join(',', types))}\"" : "";
                var says = FileDemoNote + (f.Required ? " " + FileDemoBlocked : "");
                sb.Append($"<label for=\"{id}\">{label}{req}</label>{help}{err}");
                sb.Append($"<input id=\"{id}\" type=\"file\"{accept} aria-describedby=\"{id}-note\">");
                sb.Append($"<p class=\"lw-form__note\" id=\"{id}-note\">{Html.E(says)}</p>");
                break;
            }
            case "file":
                // No control: the note says why. A required one can't be answered, so the form can't be sent from here;
                // when Send is refused for it, the error says so in the note's place.
                sb.Append($"<p class=\"lw-form__label\" id=\"{id}\" tabindex=\"-1\">{label}{req}</p>{help}{err}");
                if (error is not null) break;
                sb.Append(f.Required
                    ? $"<p class=\"lw-form__note\">{Html.E(FileBlocked)}</p>"
                    : "<p class=\"lw-form__note\">File uploads aren't available on this site" + (o.Demo ? " (it's a demo)" : "") +
                      ". You can add a link in another field instead.</p>");
                break;
            default:
                sb.Append($"<label for=\"{id}\">{label}{req}</label>{help}{err}");
                sb.Append($"<input id=\"{id}\" name=\"{name}\" type=\"text\" value=\"{value}\"{aria}>");
                break;
        }
        sb.Append("</div>");
    }

    private static void Group(StringBuilder sb, FormField f, string label, string req, string help, string err, string aria,
        IReadOnlyList<(string Value, string Label)> items, string type, Func<string, bool> isChecked, string? extraClass = null)
    {
        var id = Id(f.Key);
        var name = FieldPrefix + f.Key;
        var role = type == "radio" ? "radiogroup" : "group";
        sb.Append($"<fieldset class=\"lw-form__group{(extraClass is null ? "" : " " + extraClass)}\" role=\"{role}\"{aria}><legend>{label}{req}</legend>{help}{err}");
        for (var i = 0; i < items.Count; i++)
        {
            var (value, text) = items[i];
            sb.Append($"<div class=\"lw-form__choice\"><input id=\"{id}-{i}\" name=\"{name}\" type=\"{type}\" value=\"{Html.E(value)}\"" +
                      $"{(isChecked(value) ? " checked" : "")}><label for=\"{id}-{i}\">{Html.E(text)}</label></div>");
        }
        sb.Append("</fieldset>");
    }

    private static void Parts(StringBuilder sb, FormField f, string label, string req, string help, string err, string aria,
        JsonObject? current, IReadOnlyList<(string Key, string Label, string Auto)> parts)
    {
        var id = Id(f.Key);
        sb.Append($"<fieldset class=\"lw-form__group lw-form__parts\" role=\"group\"{aria}><legend>{label}{req}</legend>{help}{err}");
        foreach (var (key, text, auto) in parts)
        {
            var v = Html.E(Js.IsString(current?[key], out var s) ? s : "");
            sb.Append($"<div class=\"lw-form__part\"><label for=\"{id}-{key}\">{Html.E(text)}</label>" +
                      $"<input id=\"{id}-{key}\" name=\"{FieldPrefix}{f.Key}.{key}\" type=\"text\" autocomplete=\"{auto}\" value=\"{v}\"></div>");
        }
        sb.Append("</fieldset>");
    }

    private static string MaxLength(FormField f, int fallback) =>
        $" maxlength=\"{((int)(f.Validation?.MaxLength ?? fallback)).ToString(CultureInfo.InvariantCulture)}\"";

    private static string AutoComplete(string key, string? byType) => (key, byType) switch
    {
        (_, "email") => " autocomplete=\"email\"",
        (_, "tel") => " autocomplete=\"tel\"",
        (_, "url") => " autocomplete=\"url\"",
        ("name" or "full_name" or "your_name", _) => " autocomplete=\"name\"",
        ("company" or "organization" or "organisation", _) => " autocomplete=\"organization\"",
        _ => "",
    };

    /// <summary>
    /// Reads one step's answers from a posted form into <paramref name="answers"/>: fields of the step that were not
    /// posted (an unchecked box, no radio chosen) are cleared.
    /// </summary>
    public static void ReadStep(FormDef def, FormStep step, IFormCollection form, JsonObject answers)
    {
        foreach (var key in step.Fields)
        {
            var f = def.Field(key);
            if (f is null || FormEngine.IsDisplay(f) || f.Type is "hidden" or "calculation" or "file") continue;
            answers.Remove(key);
            switch (f.Type)
            {
                case "multi_choice":
                {
                    var values = form[FieldPrefix + key].Where(v => !string.IsNullOrEmpty(v)).Select(v => (JsonNode?)JsonValue.Create(v)).ToArray();
                    if (values.Length > 0) answers[key] = new JsonArray(values);
                    break;
                }
                case "name" or "address":
                {
                    var parts = new JsonObject();
                    foreach (var p in f.Type == "name" ? FormEngine.NameParts : FormEngine.AddressParts)
                        if (form[$"{FieldPrefix}{key}.{p}"].ToString() is { Length: > 0 } v) parts[p] = v;
                    if (parts.Count > 0) answers[key] = parts;
                    break;
                }
                default:
                    if (form.TryGetValue(FieldPrefix + key, out var raw) && raw.ToString() is { } s && s.Length > 0) answers[key] = s;
                    break;
            }
        }
    }
}
