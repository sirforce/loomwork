# Loomwork.Client

Typed .NET client for the [Loomwork](https://loomwork.link) headless CMS API. Targets .NET 8 and later.

```csharp
// Program.cs (ASP.NET Core)
builder.Services.AddLoomworkClient(o =>
{
    o.BaseUrl = builder.Configuration["Loomwork:ApiUrl"]!;   // e.g. http://localhost:3800
    o.Token = builder.Configuration["Loomwork:ReadToken"]!;  // an environment read key
    o.Locale = "en";
});

// In a page or controller
public class BlogModel(LoomworkClient cms) : PageModel
{
    public Post? Post { get; private set; }

    public async Task<IActionResult> OnGetAsync(string slug)
    {
        Post = await cms.Posts.GetOrNullAsync(slug);
        return Post is null ? NotFound() : Page();
    }
}
```

```cshtml
@* _Layout.cshtml head: the item's resolved SEO block as meta, link and JSON-LD tags *@
@Html.Raw(Loomwork.Client.HeadTags.Render(Model.Post!.Seo!))
```

| Area | Methods |
|------|---------|
| Pages | `Pages.ListAsync(type, opts)`, `Pages.GetAsync<TFields>(type, slug)`, `Pages.GetOrNullAsync<TFields>(...)` |
| Posts | `Posts.ListAsync(new PostListOptions { Category, Tag, Author })`, `Posts.GetAsync(slug)`, `Posts.GetOrNullAsync(slug)`, `Posts.SearchAsync(q)` |
| Collections | `Collections.ListAsync<T>(key)` |
| Taxonomy | `Authors`, `Categories`, `Tags`: `.ListAsync()`, `.GetAsync(slug)` |
| SEO | `Seo.SiteAsync()`, `Seo.RobotsAsync()`, `Seo.LlmsAsync()`, `Seo.SitemapAsync()`, `Seo.RedirectsAsync()` |
| Content model | `Schema.PageTypesAsync()`, `Schema.CollectionsAsync()`, `Schema.ComponentsAsync()` (a read key is enough) |
| Media | `Media.ListAsync(new MediaListOptions { Type = "image" })` |
| Forms | `Forms.GetAsync(key)`, `Forms.SubmitAsync(key, new FormAnswersSubmission { Answers = ..., StartedToken = ..., TurnstileToken = ... })` (or a plain `FormSubmission`), `Forms.EventAsync(key, "view")`, `Forms.UploadFileAsync(key, field, stream, fileName)` for a file field (its result is the field's answer) |
| Commerce | `Commerce.ProductsAsync(new ProductListOptions { Category = ... })`, `Commerce.ProductAsync(slug)`, `Commerce.QuoteAsync(lines, visitorIp)`, `Commerce.CheckoutAsync(new CheckoutRequest { Provider = "stripe", ... })`, `Commerce.CapturePayPalAsync(orderId, token)`, `Commerce.OrderStatusAsync(orderId, token)`; money is integer minor units, and 409 QUOTE_CHANGED carries `LoomworkException.Details` |
| Head | `HeadTags.Render(seo)`: HTML-encoded tags; JSON-LD escaped so content can't break out of the script element |

Errors throw `LoomworkException` (`Status`, `Code`, `Message`); `GetOrNullAsync` returns `null` on 404.

MIT licensed.
