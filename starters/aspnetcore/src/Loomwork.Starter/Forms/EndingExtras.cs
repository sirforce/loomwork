using System.Text;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Forms;

/// <summary>The button of an ending: a label and an http(s) address or a path of this site.</summary>
public sealed record EndingButton(string Label, string Url);

/// <summary>
/// What an ending has beside its title and plain message (spec 080): rich content and a button. The API sends them
/// as <c>ending.body_html</c> (variables filled in, already cleaned) and <c>ending.button</c>; both are checked
/// again here, so nothing reaches a page that the site's own rules do not allow. An older API sends neither.
/// </summary>
public sealed record EndingExtras(string? BodyHtml, EndingButton? Button)
{
    /// <summary>Cleans what the API sent: null when there is no usable content and no usable button.</summary>
    public static EndingExtras? From(string? bodyHtml, string? buttonLabel, string? buttonUrl)
    {
        var body = SafeHtml.SanitizeEnding(bodyHtml);
        var label = buttonLabel?.Trim() ?? "";
        var url = buttonUrl?.Trim() ?? "";
        var button = label.Length > 0 && (SafeHtml.IsHttpUrl(url) || SafeHtml.IsSitePath(url)) ? new EndingButton(label, url) : null;
        return string.IsNullOrWhiteSpace(body) && button is null ? null : new EndingExtras(string.IsNullOrWhiteSpace(body) ? null : body, button);
    }

    /// <summary>The content and button of the ending the API answered, cleaned; null when it has neither (an older API sends neither).</summary>
    public static EndingExtras? From(Loomwork.Client.FormEnding? ending) =>
        ending is null ? null : From(ending.BodyHtml, ending.Button?.Label, ending.Button?.Url);

    /// <summary>
    /// The ending under its title: the rich content when there is one, else the plain message; then the button.
    /// <paramref name="href"/> turns the button's label and address into the link to write (locale prefix, demo rule).
    /// </summary>
    public static string Html(string? message, EndingExtras? extras, Func<string?, string?, string> href)
    {
        var sb = new StringBuilder();
        // .prose gives the content the spacing of any rich text; BodyHtml was cleaned in From.
        if (extras?.BodyHtml is { Length: > 0 } body) sb.Append($"<div class=\"lw-ending__body prose\" data-lw-ending-body>{body}</div>");
        else sb.Append(FieldRenderer.Paragraphs(message ?? ""));
        if (extras?.Button is { } button)
        {
            var url = href(button.Label, button.Url);
            if (SafeHtml.IsHttpUrl(url) || SafeHtml.IsSitePath(url))
                sb.Append($"<p class=\"lw-ending__actions\"><a class=\"button button--primary\" data-lw-ending-button href=\"{Rendering.Html.E(url)}\"" +
                          $"{(SafeHtml.IsHttpUrl(url) ? " rel=\"noopener noreferrer\"" : "")}>{Rendering.Html.E(button.Label)}</a></p>");
        }
        return sb.ToString();
    }
}
