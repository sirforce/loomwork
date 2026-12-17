namespace Loomwork.Starter.Rendering;

/// <summary>
/// The responsive header (same rules as the JavaScript starters' nav.ts): one row when the logo, links and actions
/// fit, else a "Menu" button. <see cref="Fit"/> estimates the width a one-row header needs from the labels, so CSS
/// picks the right layout before wwwroot/js/nav.js measures the real row.
/// </summary>
public static class NavLayout
{
    private static readonly (string Fit, int Width)[] Fits = [("sm", 640), ("md", 768), ("lg", 1024), ("xl", 1280), ("2xl", 1536), ("3xl", 1920)];

    public static string Fit(string brand, IEnumerable<string> labels, IEnumerable<string>? actions = null)
    {
        static int Chars(string s) => new System.Globalization.StringInfo(s).LengthInTextElements;
        var needed = 40 + 10 + Chars(brand) * 10.5
            + labels.Sum(l => Chars(l) * 8.6 + 24)
            + (actions ?? []).Sum(a => Chars(a) * 8.6 + 48)
            + 2 * 16 + 40;
        foreach (var (fit, width) in Fits)
            if (needed <= width) return fit;
        return "never";
    }
}
