using System.Text;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Forms;

/// <summary>The button of an ending: a label and an http(s) address or a path of this site.</summary>
public sealed record EndingButton(string Label, string Url);

/// <summary>The page of this site an ending belongs on (spec 080 step 2): its path and its title, which may be empty.</summary>
public sealed record EndingPage(string Path, string Title);

/// <summary>
/// What an ending has beside its title and plain message (spec 080): rich content, a button and, since step 2, a
/// page of the site. The API sends them as <c>ending.body_html</c> (variables filled in, already cleaned),
/// <c>ending.button</c> and <c>ending.page</c>; all are checked again here, so nothing reaches a page that the
/// site's own rules do not allow. An older API sends none.
/// </summary>
public sealed record EndingExtras(string? BodyHtml, EndingButton? Button, EndingPage? Page = null)
{
    /// <summary>Cleans what the API sent: null when there is no usable content, button or page.</summary>
    public static EndingExtras? From(string? bodyHtml, string? buttonLabel, string? buttonUrl, EndingPage? page = null)
    {
        var body = SafeHtml.SanitizeEnding(bodyHtml);
        var label = buttonLabel?.Trim() ?? "";
        var url = buttonUrl?.Trim() ?? "";
        var button = label.Length > 0 && (SafeHtml.IsHttpUrl(url) || SafeHtml.IsSitePath(url)) ? new EndingButton(label, url) : null;
        var to = page is not null && SafeHtml.IsEndingPagePath(page.Path) ? page with { Title = (page.Title ?? "").Trim() } : null;
        return string.IsNullOrWhiteSpace(body) && button is null && to is null ? null : new EndingExtras(string.IsNullOrWhiteSpace(body) ? null : body, button, to);
    }

    /// <summary>The content, button and page of the ending the API answered, cleaned; null when it has none (an older API sends none).</summary>
    public static EndingExtras? From(Loomwork.Client.FormEnding? ending) =>
        ending is null ? null : From(ending.BodyHtml, ending.Button?.Label, ending.Button?.Url, ending.Page is { } page ? new EndingPage(page.Path, page.Title) : null);

    /// <summary>
    /// The ending under its title: the rich content when there is one, else the plain message; then the button; then
    /// a link to the page the ending belongs on, when it names one.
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
        // Step 2: this starter has no script for forms, so the ending is shown here, in the response to the post,
        // and the page it belongs on is one link away. The path comes from the API with its locale prefix.
        if (extras?.Page is { } page && SafeHtml.IsEndingPagePath(page.Path))
            sb.Append($"<p class=\"lw-ending__continue\"><a data-lw-ending-continue href=\"{Rendering.Html.E(page.Path)}\">" +
                      $"{(page.Title.Length > 0 ? "Continue to " + Rendering.Html.E(page.Title) : "Continue")}</a></p>");
        return sb.ToString();
    }
}
