using System.Text.RegularExpressions;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Tests;

/// <summary>The responsive header: the size estimate, the server markup of the menu button and its script.</summary>
public sealed class NavTests
{
    [Fact]
    public void A_short_menu_fits_one_row_on_tablets()
    {
        Assert.Equal("sm", NavLayout.Fit("Relay", ["Product", "Pricing", "Blog"]));
    }

    [Fact]
    public void Nine_links_and_a_cart_need_a_wide_screen()
    {
        string[] labels = ["About us", "Brew guides", "Coffee subscriptions", "Our cafés", "Shop coffee", "Wholesale", "Journal", "Frequently asked questions", "Contact us"];
        Assert.Contains(NavLayout.Fit("Ember & Oak Coffee", labels, ["Cart"]), new[] { "2xl", "3xl" });
        Assert.Equal("never", NavLayout.Fit("Site", Enumerable.Range(0, 30).Select(i => $"Section number {i}")));
    }

    [Fact]
    public async Task The_header_has_one_nav_and_a_closed_menu_button_that_controls_it()
    {
        await using var site = new StubSite(("LOOMWORK_DEMO", "true"), ("SITE_URL", "https://nav.example"));
        var html = await site.Client().GetStringAsync("/privacy");
        var header = Regex.Match(html, "<header class=\"site-header\".*?</header>", RegexOptions.Singleline).Value;
        Assert.Matches("<header class=\"site-header\" id=\"site-header\" data-lw-nav data-nav-fit=\"(sm|md|lg|xl|2xl|3xl|never)\">", header);
        Assert.Single(Regex.Matches(header, "<nav class=\"site-nav\""));
        Assert.DoesNotContain("<details", header);
        var toggle = Regex.Match(header, "<button[^>]*data-lw-nav-toggle[^>]*>").Value;
        Assert.Contains("type=\"button\"", toggle);
        Assert.Contains("aria-expanded=\"false\"", toggle);
        Assert.Contains("aria-controls=\"site-menu\"", toggle);
        Assert.Contains("id=\"site-menu\" data-lw-nav-menu", header);
        Assert.True(header.IndexOf("data-lw-nav-toggle", StringComparison.Ordinal) < header.IndexOf("id=\"site-menu\"", StringComparison.Ordinal), "the button comes before the links it opens");
        Assert.Matches("<script src=\"/js/nav.js\\?v=[^\"]+\" defer></script>", html);
        Assert.Contains("viewport-fit=cover", html);
    }

    [Fact]
    public async Task The_menu_script_closes_on_escape_and_locks_scrolling()
    {
        await using var site = new StubSite();
        var js = await site.Client().GetStringAsync("/js/nav.js");
        Assert.Contains("e.key === 'Escape'", js);
        Assert.Contains("lw-nav-locked", js);
        Assert.Contains("aria-expanded", js);
        Assert.Contains("ResizeObserver", js);
    }

    [Fact]
    public async Task Without_javascript_links_stand_in_for_the_menu_button()
    {
        await using var site = new StubSite(("LOOMWORK_DEMO", "true"), ("SITE_URL", "https://nav.example"));
        var html = await site.Client().GetStringAsync("/privacy");
        var header = Regex.Match(html, "<header class=\"site-header\".*?</header>", RegexOptions.Singleline).Value;
        Assert.Contains("<a class=\"nav-toggle\" href=\"#site-header\" data-lw-nav-fallback=\"open\"><span class=\"nav-toggle__icon\" aria-hidden=\"true\"></span><span class=\"nav-toggle__label\">Menu</span></a>", header);
        Assert.Contains("<a class=\"nav-toggle\" href=\"#site-menu\" data-lw-nav-fallback=\"close\" aria-label=\"Close menu\"><span class=\"nav-toggle__icon\" aria-hidden=\"true\"></span><span class=\"nav-toggle__label\">Menu</span></a>", header);
        Assert.True(header.IndexOf("data-lw-nav-fallback=\"close\"", StringComparison.Ordinal) < header.IndexOf("data-lw-nav-toggle", StringComparison.Ordinal), "the links come before the button");
        Assert.Equal("Fermer le menu", Strings.T("fr", "close_menu"));
        var res = await site.Client().GetAsync("/privacy");
        Assert.Equal(LightboxTests.StrictPolicy, res.Headers.GetValues("Content-Security-Policy").Single());
    }

    [Fact]
    public async Task The_stylesheet_opens_the_menu_for_target_until_the_script_takes_over()
    {
        await using var site = new StubSite();
        var css = await site.Client().GetStringAsync("/css/site.css");
        var theme = await site.Client().GetStringAsync("/css/theme.css");
        Assert.Contains(".site-header:not([data-nav-enhanced]) [data-lw-nav-toggle], .site-header[data-nav-enhanced] .nav-toggle[data-lw-nav-fallback], .nav-toggle[data-lw-nav-fallback=\"close\"] { display: none; }", css);
        Assert.Contains(".site-header:not([data-nav-enhanced]):target .nav-toggle[data-lw-nav-fallback=\"close\"] { display: var(--nav-toggle-display); }", css);
        Assert.Contains(".site-header:is(:where(:not([data-nav-enhanced]):target), [data-nav-open]) .site-nav {", css);
        Assert.DoesNotContain(".site-header[data-nav-open]", css + theme);
    }

    [Fact]
    public async Task The_menu_script_takes_over_from_the_links()
    {
        await using var site = new StubSite();
        var js = await site.Client().GetStringAsync("/js/nav.js");
        Assert.Contains("data-nav-enhanced", js);
        Assert.Contains("data-lw-nav-fallback", js);
        Assert.Contains("history.replaceState", js);
        Assert.Contains("data-nav-handover", js);
        Assert.Contains("if (open) header.removeAttribute('data-nav-open');", js);
    }
}
