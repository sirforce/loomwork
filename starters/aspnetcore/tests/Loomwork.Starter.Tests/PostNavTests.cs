using System.Text.Json.Nodes;
using Loomwork.Client;
using Loomwork.Starter.Rendering;
using Loomwork.Starter.Security;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Previous / next post links at the bottom of a post (<see cref="PostNav"/>, same rules as the JavaScript starters'
/// post-nav.ts), the post body as a lightbox scope, and the Content-Security-Policy staying as strict as before.
/// </summary>
public sealed class PostNavTests
{
    private static Post P(string slug, string? published) =>
        new() { Slug = slug, Title = slug.ToUpperInvariant(), Published = published is null ? null : DateTimeOffset.Parse(published) };

    private static readonly Post[] Posts = [P("b", "2026-02-01T00:00:00Z"), P("a", "2026-01-01T00:00:00Z"), P("c", "2026-03-01T00:00:00Z")];

    [Fact]
    public void Previous_is_the_older_post_and_next_the_newer_one()
    {
        Assert.Equal(["c", "b", "a"], PostNav.SortNewestFirst(Posts).Select(p => p.Slug));
        var n = PostNav.Find(Posts, "b");
        Assert.Equal("a", n.Previous?.Slug);
        Assert.Equal("c", n.Next?.Slug);
    }

    [Fact]
    public void The_oldest_and_newest_posts_have_one_side_and_an_unknown_post_none()
    {
        Assert.Equal(new PostNeighbours(null, Posts[0]), PostNav.Find(Posts, "a"));
        Assert.Equal(new PostNeighbours(Posts[0], null), PostNav.Find(Posts, "c"));
        Assert.False(PostNav.Find(Posts, "zzz").Any);
        Assert.False(PostNav.Find([Posts[0]], "b").Any);
    }

    [Fact]
    public void Same_moment_posts_keep_the_list_order_and_drafts_count_as_newest()
    {
        Post[] same = [P("x", "2026-01-01T00:00:00Z"), P("y", "2026-01-01T00:00:00Z"), P("draft", null)];
        Assert.Equal(["draft", "x", "y"], PostNav.SortNewestFirst(same).Select(p => p.Slug));
        Assert.Equal(new PostNeighbours(same[1], same[2]), PostNav.Find(same, "x"));
    }

    [Fact]
    public async Task FindAsync_stops_once_the_post_and_the_one_after_it_are_known()
    {
        Post[][] pages = [[P("e", "2026-05-01"), P("d", "2026-04-01")], [P("c", "2026-03-01"), P("b", "2026-02-01")], [P("a", "2026-01-01")]];
        var calls = 0;
        Task<Paginated<Post>> Load(int page)
        {
            calls++;
            return Task.FromResult(new Paginated<Post>(new PageMeta(5, null, page < pages.Length ? page + 1 : null), pages[page - 1]));
        }
        var n = await PostNav.FindAsync(Load, "e");
        Assert.Equal(("d", (string?)null), (n.Previous?.Slug, n.Next?.Slug));
        Assert.Equal(1, calls);
        calls = 0;
        n = await PostNav.FindAsync(Load, "d");
        Assert.Equal(("c", "e"), (n.Previous?.Slug, n.Next?.Slug));
        Assert.Equal(2, calls);
        calls = 0;
        Assert.False((await PostNav.FindAsync(Load, "missing", maxPages: 2)).Any);
        Assert.Equal(2, calls);
    }

    // ---------------------------------------------------------------- the rendered post

    private static JsonObject PostJson(string slug, string published, string? image = null, string body = "<p>Hi</p>") => new()
    {
        ["slug"] = slug, ["title"] = $"Post {slug}", ["status"] = "published", ["published"] = published, ["body"] = body,
        ["featured_image"] = image, ["featured_image_alt"] = image is null ? null : "A harbour", ["categories"] = new JsonArray(), ["tags"] = new JsonArray(),
    };

    private static StubSite SiteWithPosts(out List<string> listCalls)
    {
        var posts = new[]
        {
            PostJson("newest", "2026-03-01T09:00:00Z"),
            PostJson("middle", "2026-02-01T09:00:00Z", body: "<p>Text</p><figure><img src=\"https://media.test/boat.jpg\" alt=\"A boat\"><figcaption>Boat</figcaption></figure>"),
            PostJson("oldest", "2026-01-01T09:00:00Z", image: "https://media.test/harbour.jpg"),
        };
        var calls = new List<string>();
        listCalls = calls;
        var site = new StubSite();
        site.Api.Handle = (method, path, _) =>
        {
            if (method != "GET") return null;
            var bare = path.Split('?')[0];
            if (bare == "/v2/posts/")
            {
                lock (calls) calls.Add(path);
                var data = new JsonArray(posts.Select(p => (JsonNode)p.DeepClone()).ToArray());
                return (200, new JsonObject { ["data"] = data, ["meta"] = new JsonObject { ["count"] = 3, ["previous_page"] = null, ["next_page"] = null } }.ToJsonString());
            }
            var post = posts.FirstOrDefault(p => bare == $"/v2/posts/{p["slug"]}/");
            return post is null ? null : (200, new JsonObject { ["data"] = post.DeepClone() }.ToJsonString());
        };
        return site;
    }

    [Fact]
    public async Task A_post_links_to_the_older_and_newer_post_after_the_body_and_the_policy_is_unchanged()
    {
        await using var site = SiteWithPosts(out var calls);
        var res = await site.Client().GetAsync("/blog/middle");
        var html = await res.Content.ReadAsStringAsync();
        Assert.Contains("<nav class=\"post-nav\" aria-label=\"More posts\">", html);
        Assert.Contains("<a class=\"post-nav__link\" href=\"/blog/oldest\" rel=\"prev\">", html);
        Assert.Contains("<a class=\"post-nav__link\" href=\"/blog/newest\" rel=\"next\">", html);
        Assert.Contains("<span class=\"post-nav__label\">Previous post</span>", html);
        Assert.Contains("<span class=\"post-nav__title\">Post oldest</span>", html);
        Assert.Contains("<img class=\"post-nav__thumb\" src=\"https://media.test/harbour.jpg\" alt=\"\" width=\"64\" height=\"64\" loading=\"lazy\" decoding=\"async\" data-no-lightbox>", html);
        Assert.Matches("<time class=\"post-nav__date\" datetime=\"2026-01-01T09:00:00[^\"]*\">1 January 2026</time>", html);
        Assert.True(html.IndexOf("post-nav", StringComparison.Ordinal) > html.IndexOf("post__body", StringComparison.Ordinal));
        // the body is a lightbox scope, and its image links to its full size
        Assert.Contains("<div class=\"prose post__body\" data-lightbox-scope>", html);
        Assert.Contains("<a class=\"lw-lightbox-link\" href=\"https://media.test/boat.jpg\" data-lightbox=\"auto\"", html);
        // one request: 100 posts, no bodies, the post's locale
        var list = Assert.Single(calls, c => c.Contains("page_size=100"));
        Assert.Contains("exclude_body=true", list);
        Assert.Contains("locale=en", list);
        Assert.Equal(LightboxTests.StrictPolicy, res.Headers.GetValues("Content-Security-Policy").Single());
        Assert.DoesNotContain(" style=\"", html[html.IndexOf("<nav class=\"post-nav\"", StringComparison.Ordinal)..]);
    }

    [Fact]
    public async Task The_newest_post_has_only_a_previous_link_and_the_oldest_only_a_next_one()
    {
        await using var site = SiteWithPosts(out _);
        var newest = await site.Client().GetStringAsync("/blog/newest");
        Assert.Contains("rel=\"prev\"", newest);
        Assert.DoesNotContain("post-nav__item--next", newest);
        var oldest = await site.Client().GetStringAsync("/blog/oldest");
        Assert.Contains("post-nav__item--next", oldest);
        Assert.DoesNotContain("post-nav__item--previous", oldest);
    }

    [Fact]
    public void The_stylesheet_lays_the_cards_out_side_by_side_and_stacks_them_on_phones()
    {
        var css = File.ReadAllText(Path.Combine(SampleSet.RepoRoot(), "starters", "aspnetcore", "src", "Loomwork.Starter", "wwwroot", "css", "site.css"));
        Assert.Contains(".post-nav__list {", css);
        Assert.Contains("grid-template-columns: repeat(2, minmax(0, 1fr));", css);
        Assert.Contains("@media (max-width: 640px)", css);
        Assert.Contains("min-height: 44px;", css);
        Assert.Contains(".post-nav__link:focus-visible", css);
    }
}
