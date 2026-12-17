using System.Text.Json.Nodes;

namespace Loomwork.Starter.Rendering;

/// <summary>Image sizes by URL, from the media library (GET /v2/media/), so every img has width and height.</summary>
public sealed class ImageCatalog(IReadOnlyDictionary<string, (int Width, int Height)> sizes)
{
    public static readonly ImageCatalog Empty = new(new Dictionary<string, (int, int)>());

    public (int Width, int Height)? Size(string url) => sizes.TryGetValue(url, out var s) ? s : null;

    public int Count => sizes.Count;

    public static ImageCatalog FromMediaRecords(IEnumerable<JsonNode?> records)
    {
        var d = new Dictionary<string, (int, int)>(StringComparer.Ordinal);
        foreach (var r in records)
        {
            if (r is not JsonObject o) continue;
            var url = (string?)o["url"];
            if (url is null || o["width"] is not JsonValue wv || o["height"] is not JsonValue hv) continue;
            if (wv.TryGetValue(out int w) && hv.TryGetValue(out int h) && w > 0 && h > 0) d[url] = (w, h);
        }
        return new ImageCatalog(d);
    }
}

public static class Img
{
    /// <summary>
    /// An img with width, height and alt. Unknown sizes fall back to the given aspect box (object-fit: cover keeps
    /// it undistorted). The first image of a page loads eagerly with high priority; others lazy-load.
    /// </summary>
    public static string Tag(string url, string? alt, RenderContext ctx, string? cssClass = null,
        int fallbackWidth = 1200, int fallbackHeight = 800, bool? eager = null, string? sizes = null)
    {
        var size = ctx.Images.Size(url);
        var (w, h) = size ?? (fallbackWidth, fallbackHeight);
        var cls = cssClass;
        if (size is null) cls = string.IsNullOrEmpty(cls) ? "img-cover" : cls + " img-cover";
        var isEager = eager ?? ctx.TakeEager();
        var loading = isEager ? "loading=\"eager\" fetchpriority=\"high\"" : "loading=\"lazy\"";
        return $"<img src=\"{Html.Url(url)}\" alt=\"{Html.E(alt ?? "")}\" width=\"{w}\" height=\"{h}\" {loading} decoding=\"async\"" +
               (sizes is null ? "" : $" sizes=\"{Html.E(sizes)}\"") +
               (string.IsNullOrEmpty(cls) ? "" : $" class=\"{Html.E(cls)}\"") + ">";
    }
}
