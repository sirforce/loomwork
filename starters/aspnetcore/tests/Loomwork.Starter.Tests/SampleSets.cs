using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Tests;

public sealed record SamplePage(string Set, string Slug, string PageType, string Title, JsonObject Fields);

public sealed record SampleItem(string Collection, string Id, JsonObject Fields);

/// <summary>
/// One sample content set read straight from samples/&lt;set&gt;/content (no build step), shaped like delivery
/// API data: "media:x" becomes a media URL, references stay as "@page/…" and "@collection/…" and are resolved
/// by <see cref="FixtureReferences"/>.
/// </summary>
public sealed partial class SampleSet
{
    public static readonly string[] Names = ["ember-and-oak", "harbor-table", "northlight-studio", "relay", "wayfarer-journal"];
    private static readonly Dictionary<string, SampleSet> Loaded = new();

    public required string Name { get; init; }
    public required SchemaRegistry Schema { get; init; }
    public required IReadOnlyList<SamplePage> Pages { get; init; }
    public required IReadOnlyList<SampleItem> Items { get; init; }
    public required JsonObject Pack { get; init; }

    public static SampleSet Load(string name)
    {
        lock (Loaded)
        {
            if (Loaded.TryGetValue(name, out var hit)) return hit;
            var dir = Path.Combine(RepoRoot(), "samples", name, "content");
            JsonNode Read(string path) => JsonNode.Parse(MediaRef().Replace(File.ReadAllText(path), m => $"https://samples.loomwork.local/{name}/{m.Groups[1].Value}"))!;

            var schema = Read(Path.Combine(dir, "schema.json"));
            var pages = Directory.GetFiles(Path.Combine(dir, "pages"), "*.json").Order().Select(f =>
            {
                var o = Read(f).AsObject();
                return new SamplePage(name, Path.GetFileNameWithoutExtension(f), (string)o["page_type"]!, (string?)o["title"] ?? "", o["fields"]!.AsObject());
            }).ToList();
            var items = new List<SampleItem>();
            var itemsDir = Path.Combine(dir, "items");
            if (Directory.Exists(itemsDir))
                foreach (var f in Directory.GetFiles(itemsDir, "*.json").Order())
                    foreach (var i in Read(f).AsArray().OfType<JsonObject>())
                        items.Add(new SampleItem(Path.GetFileNameWithoutExtension(f), i["id"]!.ToString(), i["fields"]!.AsObject()));
            var set = new SampleSet
            {
                Name = name,
                Schema = SchemaRegistry.Parse(schema["page_types"]!.AsArray(), schema["collections"]!.AsArray()),
                Pages = pages,
                Items = items,
                Pack = Read(Path.Combine(dir, "pack.json")).AsObject(),
            };
            Loaded[name] = set;
            return set;
        }
    }

    public static string RepoRoot()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d is not null && !(Directory.Exists(Path.Combine(d.FullName, "samples", "ember-and-oak")) && Directory.Exists(Path.Combine(d.FullName, "packages"))))
            d = d.Parent;
        return d?.FullName ?? throw new InvalidOperationException("Repository root not found");
    }

    /// <summary>A fresh copy of a page's fields with references resolved, ready to render.</summary>
    public async Task<JsonObject> ExpandedFields(SamplePage page)
    {
        var fields = (JsonObject)page.Fields.DeepClone();
        var def = Schema.PageType(page.PageType);
        await ReferenceExpander.ExpandAsync(fields, def!.Fields, def, new FixtureReferences(this), CancellationToken.None);
        return fields;
    }

    public RenderContext Context() => new() { Schema = Schema, Locale = "en" };

    [GeneratedRegex(@"media:([A-Za-z0-9._-]+)")] private static partial Regex MediaRef();
}

/// <summary>Resolves the sample sources' "@page/slug" and "@collection/id" references.</summary>
public sealed class FixtureReferences(SampleSet set) : IReferenceSource
{
    public Task<RefTarget?> ResolveAsync(FieldDef field, JsonNode raw, CancellationToken ct)
    {
        var s = Html.Str(raw);
        if (s is null || !s.StartsWith('@')) return Task.FromResult<RefTarget?>(null);
        var slash = s.IndexOf('/');
        var kind = s[1..slash];
        var id = s[(slash + 1)..];
        if (kind == "page")
        {
            var page = set.Pages.FirstOrDefault(p => p.Slug == id);
            if (page is null) return Task.FromResult<RefTarget?>(null);
            var type = set.Schema.PageType(page.PageType);
            return Task.FromResult<RefTarget?>(new RefTarget(page.Fields, type, UrlPatterns.Build(type?.UrlPattern ?? "/{slug}", page.Slug, page.Fields), page.Title));
        }
        var item = set.Items.FirstOrDefault(i => i.Collection == kind && i.Id == id);
        if (item is null) return Task.FromResult<RefTarget?>(null);
        var col = set.Schema.Collection(kind);
        var href = UrlPatterns.Build(col?.UrlPattern, Html.Str(item.Fields, "slug") ?? id, item.Fields);
        return Task.FromResult<RefTarget?>(new RefTarget(item.Fields, col, href));
    }
}
