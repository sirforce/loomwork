using System.Text;
using Loomwork.Starter.Analytics;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Demo;

/// <summary>
/// Pages the starter writes itself: /privacy (built from what is actually enabled: analytics providers, Turnstile,
/// the forms API) and, on demos, /demo, where buttons that would buy, book or sign up lead.
/// </summary>
public static class SitePages
{
    public const string LoomworkContact = "info@loomwork.link";

    /// <summary>Who runs the site and how to reach them: on demos, the Loomwork project; otherwise the site's own details.</summary>
    public static (string Operator, string? Email) Controller(SiteInfo site, StarterOptions options) =>
        options.Demo ? ("Brent Ferree, for the Loomwork project", LoomworkContact) : (site.Name, Html.Str(site.Organization, "email"));

    public static string PrivacyIntro(SiteInfo site, StarterOptions options) => options.Demo
        ? $"What this demo site collects, and what it doesn't. {site.Name} is fictitious; the site is run by Brent Ferree for the Loomwork project."
        : $"What {site.Name} collects when you use this site, and what it doesn't.";

    /// <param name="commerce">The CMS has a commerce catalog: explain the cart (local storage) and provider-hosted payments.</param>
    public static string Privacy(SiteInfo site, StarterOptions options, string returnPath, bool commerce = false)
    {
        var (who, email) = Controller(site, options);
        var recipients = options.Demo ? "the Loomwork team" : Html.E(site.Name);
        var analytics = options.Analytics;
        var sb = new StringBuilder();

        sb.Append("<h2 id=\"collected\">What we collect</h2><ul>");
        foreach (var p in analytics.Providers) sb.Append($"<li id=\"analytics-{p.Id}\">{p.PrivacyHtml}</li>");
        sb.Append("<li><strong>Messages and form answers.</strong> When you send a form, your answers (for example your name, email " +
                  "address and message) and the page you sent it from are stored in the site's content management system, " +
                  $"Loomwork, and emailed to {recipients}, so we can reply. Your IP address is used for spam and rate limits " +
                  "but isn't stored with your message.</li>");
        if (options.TurnstileSiteKey is not null)
            sb.Append("<li><strong>Cloudflare Turnstile</strong> checks that forms are sent by people, not bots. It runs in your " +
                      "browser when you reach the last step of a form and doesn't set advertising cookies or track you across sites.</li>");
        if (commerce)
        {
            sb.Append($"<li id=\"cart\">{Html.E(Commerce.ShopRules.CartPrivacy)}</li>");
            sb.Append($"<li id=\"payments\">{Html.E(Commerce.ShopRules.CheckoutPrivacy)}</li>");
        }
        sb.Append("</ul>");

        sb.Append("<h2 id=\"not-collected\">What we don't do</h2><ul>");
        sb.Append(analytics.ConsentRequired
            ? "<li>No analytics cookies unless you accept them (see <a href=\"#cookies\">cookie settings</a>).</li>"
            : commerce
                ? "<li>No tracking cookies, and nothing stored in your browser except the shopping cart.</li>"
                : "<li>No tracking cookies, and nothing stored in your browser for analytics.</li>");
        sb.Append("<li>No advertising trackers, and no ad networks.</li>");
        sb.Append("<li>We never sell or rent your data, or share it except with the services named on this page, which process it for us.</li>");
        sb.Append("</ul>");

        sb.Append("<h2 id=\"cookies\">Cookies</h2>");
        sb.Append("<p>Forms use one strictly necessary cookie (<code>.AspNetCore.Antiforgery.*</code>) that protects them against " +
                  "cross-site request forgery. It holds no personal data and ends when you close your browser.</p>");
        if (analytics.ConsentRequired)
        {
            var cookieProviders = analytics.Providers.Where(p => p.NeedsConsent).ToList();
            var names = string.Join(" and ", cookieProviders.Select(p => Html.E(p.Name)));
            sb.Append($"<p>{names} {(cookieProviders.Count == 1 ? "sets" : "set")} analytics cookies, but only after you accept them. Your choice is kept for 180 days in a " +
                      $"<code>{Consent.CookieName}</code> cookie. You can change it here at any time:</p>");
            sb.Append(ConsentForm(returnPath, "privacy-consent"));
        }

        sb.Append("<h2 id=\"retention\">How long we keep it</h2><ul>");
        sb.Append("<li>Messages and form answers: up to 12 months, then deleted.</li>");
        if (commerce) sb.Append("<li>Orders: as long as the law requires for accounting (usually several years). The cart stays in your browser until checkout or until you empty it.</li>");
        if (analytics.Enabled)
            sb.Append("<li>Analytics: as long as each analytics provider keeps data (set in its own retention settings); they hold no names or email addresses.</li>");
        sb.Append("</ul>");

        sb.Append("<h2 id=\"contact\">Questions and requests</h2>");
        sb.Append($"<p>This site is run by {Html.E(who)}. ");
        sb.Append(email is not null
            ? $"To ask what we hold about you, or to have it corrected or deleted, email <a href=\"mailto:{Html.E(email)}\">{Html.E(email)}</a>.</p>"
            : "To ask what we hold about you, or to have it corrected or deleted, use the <a href=\"/contact\">contact page</a>.</p>");
        if (options.Demo)
            sb.Append($"<p>{Html.E(site.Name)} is a fictitious business. This demo shows <a href=\"{DemoNotices.LoomworkUrl}\">Loomwork</a>, " +
                      $"an open-source headless CMS; its <a href=\"{DemoNotices.RepoUrl}\">source code</a> is available under the AGPL-3.0.</p>");
        return sb.ToString();
    }

    /// <summary>The accept / reject form: works without JavaScript (POST /consent), enhanced by analytics.js.</summary>
    public static string ConsentForm(string returnPath, string idPrefix) =>
        $"<form class=\"consent__actions\" method=\"post\" action=\"/consent\" data-consent-form>" +
        $"<input type=\"hidden\" name=\"return\" value=\"{Html.E(Endpoints.SafePath(returnPath))}\">" +
        $"<button class=\"button button--primary\" type=\"submit\" name=\"choice\" value=\"accept\" id=\"{idPrefix}-accept\">Accept analytics cookies</button>" +
        $"<button class=\"button button--secondary\" type=\"submit\" name=\"choice\" value=\"reject\" id=\"{idPrefix}-reject\">Reject</button></form>";

    public static string DemoIntro(SiteInfo site) => $"{site.Name} isn't a real business, so nothing here can be bought, booked or applied for.";

    public static string DemoPage(SiteInfo site) =>
        $"<p>Every product, service, price, person, job and event on this site is fictitious. {Html.E(site.Name)} is sample " +
        $"content for <a href=\"{DemoNotices.LoomworkUrl}\">Loomwork</a>, an open-source headless CMS, and this site shows one of " +
        "its starter kits.</p>" +
        "<p>Buttons that would buy, book, sign up or apply on a real site lead here instead. The contact form works, but " +
        "messages go to the Loomwork team, not to the fictional business.</p>" +
        $"<ul><li><a href=\"{DemoNotices.LoomworkUrl}\">Learn about Loomwork</a></li>" +
        $"<li><a href=\"{DemoNotices.RepoUrl}\">Source code (AGPL-3.0)</a></li>" +
        "<li><a href=\"/contact\">Contact the Loomwork team</a></li>" +
        "<li><a href=\"/\">Back to the home page</a></li></ul>";
}
