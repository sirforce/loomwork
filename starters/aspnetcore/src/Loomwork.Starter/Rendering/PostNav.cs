using Loomwork.Client;

namespace Loomwork.Starter.Rendering;

/// <summary>The older ("Previous post") and newer ("Next post") neighbours of a post.</summary>
public sealed record PostNeighbours(Post? Previous, Post? Next)
{
    public static readonly PostNeighbours None = new(null, null);
    public bool Any => Previous is not null || Next is not null;
}

/// <summary>
/// Previous / next post links at the bottom of a blog post: the same rules and markup as the JavaScript starters'
/// post-nav.ts. Order is the blog's, by published date, newest first; unpublished drafts (preview) count as newest
/// and posts published at the same moment keep the list's order. The markup is in Pages/Site.cshtml
/// (<c>nav.post-nav</c>, <c>rel="prev"</c>/<c>rel="next"</c>), styled in wwwroot/css/site.css.
/// </summary>
public static class PostNav
{
    /// <summary>Posts per request when looking for a post's neighbours (the API's maximum).</summary>
    public const int PageSize = 100;

    /// <summary>Newest first; stable.</summary>
    public static IReadOnlyList<Post> SortNewestFirst(IEnumerable<Post> posts) =>
        posts.Select((p, i) => (p, i)).OrderByDescending(x => x.p.Published ?? DateTimeOffset.MaxValue).ThenBy(x => x.i).Select(x => x.p).ToList();

    /// <summary>The neighbours of <paramref name="slug"/> in <paramref name="posts"/> (any order); none when it isn't listed.</summary>
    public static PostNeighbours Find(IEnumerable<Post> posts, string slug)
    {
        var sorted = SortNewestFirst(posts.DistinctBy(p => p.Slug));
        var at = sorted.ToList().FindIndex(p => p.Slug == slug);
        if (at < 0) return PostNeighbours.None;
        return new PostNeighbours(at + 1 < sorted.Count ? sorted[at + 1] : null, at > 0 ? sorted[at - 1] : null);
    }

    /// <summary>
    /// Page through the posts list (newest first; <paramref name="load"/> fetches one page of <see cref="PageSize"/>
    /// posts without bodies, in the post's locale and preview mode) until the post and the one after it are known.
    /// </summary>
    public static async Task<PostNeighbours> FindAsync(Func<int, Task<Paginated<Post>>> load, string slug, int maxPages = 20)
    {
        var all = new List<Post>();
        for (var page = 1; page <= maxPages; page++)
        {
            var res = await load(page);
            all.AddRange(res.Data);
            var at = all.FindIndex(p => p.Slug == slug);
            if (res.Meta.NextPage is null || (at >= 0 && at < all.Count - 1)) break;
        }
        return Find(all, slug);
    }
}
