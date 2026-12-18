using System.Text;
using System.Text.Json.Nodes;
using Loomwork.Starter.Demo;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Commerce;

public sealed record ShopListOptions(IReadOnlyList<Product> Products, PageMeta Meta, int Page, IReadOnlyList<ProductCategory> Categories,
    string? Category, string Locale, bool Demo, string Title = "Shop");

public sealed record ProductPageOptions(string Locale, bool Demo, string? Sku);

/// <summary>
/// The shop's markup, server-rendered: the listing, the product page (gallery, variant picker, add to cart, related
/// products) and the shells of the cart and thanks pages that wwwroot/js/commerce.js fills in. Class names and data-lw-*
/// hooks are the same as in the JavaScript starters, so the styles and the browser code match.
/// </summary>
public static class CommerceHtml
{
    private static string E(string? s) => Html.E(s);

    private static string Img(string? url, string alt, string attrs = "") =>
        string.IsNullOrEmpty(url) ? "" : $"<img src=\"{E(url)}\" alt=\"{E(alt)}\" loading=\"lazy\" decoding=\"async\"{attrs}>";

    private static string SlugId(string s) => Html.Slugify(s) is { Length: > 0 } id ? id : "x";

    public static string ListHref(string? category, int page)
    {
        var q = new List<string>();
        if (!string.IsNullOrEmpty(category)) q.Add("category=" + Uri.EscapeDataString(category));
        if (page > 1) q.Add("page=" + page);
        return q.Count > 0 ? $"{ShopRules.ShopPath}?{string.Join('&', q)}" : ShopRules.ShopPath;
    }

    /// <summary>One product in a grid.</summary>
    public static string ProductCard(string slug, string title, IReadOnlyList<CommerceImage> images, PriceRange? range, string? summary, string locale, bool demo)
    {
        var image = images.FirstOrDefault();
        var sb = new StringBuilder($"<li class=\"shop-card\"><a href=\"{E(ShopRules.ProductPath(slug))}\" class=\"shop-card__link\">");
        if (image is not null) sb.Append($"<span class=\"shop-card__media\">{Img(image.Url, image.Alt ?? "")}</span>");
        sb.Append($"<span class=\"shop-card__title\">{E(title)}</span></a>");
        if (range is not null) sb.Append($"<p class=\"shop-card__price\">{E(Money.FormatRange(range, locale))}</p>");
        if (!string.IsNullOrEmpty(summary)) sb.Append($"<p class=\"shop-card__summary muted\">{E(summary)}</p>");
        if (demo) sb.Append(DemoNotices.InlineNote());
        return sb.Append("</li>").ToString();
    }

    /// <summary>Categories from a page of products (when the CMS has no category list).</summary>
    public static IReadOnlyList<ProductCategory> CategoriesFrom(IEnumerable<Product> products) =>
        products.Select(p => p.Category).OfType<ProductCategory>().DistinctBy(c => c.Slug).ToList();

    /// <summary>/shop: title, category filter, product grid and pagination.</summary>
    public static string ShopList(ShopListOptions o)
    {
        var sb = new StringBuilder("<div class=\"shop\" data-lw-shop><div class=\"shop__head\">");
        sb.Append($"<h1>{E(o.Title)}</h1><a class=\"button button--secondary\" href=\"{ShopRules.CartPath}\">View cart <span data-lw-cart-count hidden></span></a></div>");
        if (o.Demo) sb.Append($"<p class=\"demo-notice\" role=\"note\">{E(ShopRules.DemoStoreNotice)}</p>");
        if (o.Categories.Count > 0)
        {
            sb.Append($"<nav class=\"shop-filter\" aria-label=\"Categories\"><ul role=\"list\"><li><a href=\"{ShopRules.ShopPath}\"{(o.Category is null ? " aria-current=\"page\"" : "")}>All</a></li>");
            foreach (var c in o.Categories)
                sb.Append($"<li><a href=\"{E(ListHref(c.Slug, 1))}\"{(o.Category == c.Slug ? " aria-current=\"page\"" : "")}>{E(c.Title)}</a></li>");
            sb.Append("</ul></nav>");
        }
        if (o.Products.Count > 0)
        {
            sb.Append("<ul class=\"shop-grid\" role=\"list\">");
            foreach (var p in o.Products) sb.Append(ProductCard(p.Slug, p.Title, p.Images, p.PriceRange, p.Summary, o.Locale, o.Demo));
            sb.Append("</ul>");
        }
        else sb.Append("<p class=\"muted\">No products in this category yet.</p>");
        if (o.Meta.PreviousPage is not null || o.Meta.NextPage is not null)
        {
            sb.Append("<nav class=\"pagination\" aria-label=\"Pages\">");
            if (o.Meta.PreviousPage is { } prev) sb.Append($"<a rel=\"prev\" href=\"{E(ListHref(o.Category, prev))}\">Previous</a>");
            sb.Append($"<span>Page {o.Page}</span>");
            if (o.Meta.NextPage is { } next) sb.Append($"<a rel=\"next\" href=\"{E(ListHref(o.Category, next))}\">Next</a>");
            sb.Append("</nav>");
        }
        return sb.Append("</div>").ToString();
    }

    /// <summary>
    /// /shop/{slug}: breadcrumbs, gallery, title, price (and compare-at price), the variant picker as radio fieldsets,
    /// availability, quantity, add to cart, description and related products. The variants go into the page as JSON
    /// for commerce.js. The Product JSON-LD goes into the head (see <see cref="ShopRules.ProductJsonLd"/>).
    /// </summary>
    public static string ProductPage(Product p, ProductPageOptions o)
    {
        var selection = VariantPicker.InitialSelection(p.Variants, o.Sku);
        var variant = VariantPicker.Find(p.Variants, selection) ?? p.Variants.FirstOrDefault();
        var sb = new StringBuilder("<article class=\"product\" data-lw-product>");
        sb.Append($"<p class=\"breadcrumbs\"><a href=\"{ShopRules.ShopPath}\">Shop</a>");
        if (p.Category is not null) sb.Append($" / <a href=\"{E(ListHref(p.Category.Slug, 1))}\">{E(p.Category.Title)}</a>");
        sb.Append("</p><div class=\"product__layout\">");

        // Gallery
        var mainUrl = variant?.ImageUrl ?? p.Images.FirstOrDefault()?.Url;
        sb.Append("<div class=\"product__gallery\">");
        if (mainUrl is not null)
        {
            // The main image opens the lightbox; hidden links list every image, so it browses the whole gallery
            // (wwwroot/js/lightbox.js opens at the hidden twin of the image shown).
            var group = $"product-{SlugId(p.Slug)}";
            var mainAlt = p.Images.FirstOrDefault()?.Alt is { Length: > 0 } a ? a : p.Title;
            sb.Append("<div class=\"product__image\">")
              .Append(Lightbox.LinkOpen(mainUrl, mainAlt, group: group, always: true)).Append(Img(mainUrl, mainAlt, " data-lw-main-image")).Append("</a>");
            foreach (var i in p.Images)
                sb.Append($"<a hidden href=\"{E(i.Url)}\" data-lightbox data-lightbox-group=\"{E(group)}\" data-lightbox-caption=\"{E(string.IsNullOrEmpty(i.Alt) ? p.Title : i.Alt)}\"></a>");
            sb.Append("</div>");
        }
        if (p.Images.Count > 1)
        {
            sb.Append("<ul class=\"product__thumbs\" role=\"list\">");
            for (var i = 0; i < p.Images.Count; i++)
                sb.Append($"<li><button type=\"button\" class=\"product__thumb\" data-lw-thumb=\"{E(p.Images[i].Url)}\" aria-label=\"Show image {i + 1}\">{Img(p.Images[i].Url, "")}</button></li>");
            sb.Append("</ul>");
        }
        sb.Append("</div><div class=\"product__info\">");
        sb.Append($"<h1>{E(p.Title)}</h1>");
        if (o.Demo) sb.Append(DemoNotices.InlineNote());
        if (variant is not null)
        {
            var showCompare = variant.CompareAtPrice is { } cap && cap > variant.Price;
            sb.Append($"<p class=\"product__price\"><span data-lw-price>{E(Money.Format(variant.Price, variant.Currency, o.Locale))}</span> ");
            sb.Append($"<s class=\"muted\" data-lw-compare{(showCompare ? "" : " hidden")}>{(showCompare ? E(Money.Format(variant.CompareAtPrice!.Value, variant.Currency, o.Locale)) : "")}</s></p>");
        }
        if (!string.IsNullOrEmpty(p.Summary)) sb.Append($"<p class=\"product__summary\">{E(p.Summary)}</p>");

        if (variant is not null)
        {
            var max = VariantPicker.MaxQuantity(variant);
            sb.Append("<form class=\"product__buy\" data-lw-add-to-cart><div class=\"product__options\">");
            foreach (var axis in VariantPicker.OptionAxes(p.Variants))
            {
                var states = VariantPicker.OptionStates(p.Variants, selection, axis.Name);
                var id = $"opt-{SlugId(axis.Name)}";
                var legend = axis.Name.Length > 0 ? char.ToUpperInvariant(axis.Name[0]) + axis.Name[1..] : axis.Name;
                sb.Append($"<fieldset class=\"product__option\" data-lw-option=\"{E(axis.Name)}\"><legend>{E(legend)}</legend>");
                for (var n = 0; n < axis.Values.Count; n++)
                {
                    var v = axis.Values[n];
                    var state = states.GetValueOrDefault(v, "unavailable");
                    var check = selection.GetValueOrDefault(axis.Name) == v ? " checked" : "";
                    sb.Append($"<label class=\"product__choice\" data-state=\"{state}\"><input type=\"radio\" name=\"{E(id)}\" value=\"{E(v)}\" id=\"{E($"{id}-{n}")}\"{check}> <span>{E(v)}</span>{(state == "sold_out" ? " <small>(sold out)</small>" : "")}</label>");
                }
                sb.Append("</fieldset>");
            }
            sb.Append("</div>");
            sb.Append($"<p class=\"product__availability\" data-lw-availability>{E(VariantPicker.AvailabilityLabel(variant))}</p>");
            sb.Append($"<p><label for=\"lw-qty\">Quantity</label> <input id=\"lw-qty\" name=\"quantity\" type=\"number\" inputmode=\"numeric\" min=\"1\" max=\"{Math.Max(1, max)}\" value=\"1\" data-lw-quantity></p>");
            sb.Append($"<p><button type=\"submit\" class=\"button button--primary\" data-lw-add{(max > 0 ? "" : " disabled")}>Add to cart</button></p>");
            sb.Append("<p class=\"product__status\" role=\"status\" aria-live=\"polite\" data-lw-status></p>");
            sb.Append($"<input type=\"hidden\" name=\"sku\" value=\"{E(variant.Sku)}\" data-lw-sku></form>");
        }
        else sb.Append("<p class=\"muted\">This product is not available.</p>");
        sb.Append($"<p><a href=\"{ShopRules.CartPath}\">View cart <span data-lw-cart-count hidden></span></a></p></div></div>");

        // The description is rich text from the CMS; sanitized like every other rich-text field.
        if (!string.IsNullOrEmpty(p.Description)) sb.Append($"<div class=\"product__description prose\">{Rendering.SafeHtml.Rich(p.Description)}</div>");
        if (p.Related.Count > 0)
        {
            sb.Append("<section class=\"product__related\" aria-labelledby=\"related-heading\"><h2 id=\"related-heading\">You might also like</h2><ul class=\"shop-grid\" role=\"list\">");
            foreach (var r in p.Related) sb.Append(ProductCard(r.Slug, r.Title, r.Images, r.PriceRange, r.Summary, o.Locale, o.Demo));
            sb.Append("</ul></section>");
        }
        var data = new JsonObject
        {
            ["slug"] = p.Slug,
            ["title"] = p.Title,
            ["category"] = p.Category is null ? null : new JsonObject { ["slug"] = p.Category.Slug, ["title"] = p.Category.Title },
            ["variants"] = System.Text.Json.JsonSerializer.SerializeToNode(p.Variants, CommerceJson.Options),
        };
        sb.Append($"<script type=\"application/json\" data-lw-product-data>{CommerceJson.ScriptText(data)}</script>");
        return sb.Append("</article>").ToString();
    }

    /// <summary>The cart page before commerce.js takes over (it reads the cart from localStorage and quotes it).</summary>
    public static string CartShell(bool demo) =>
        $"<div class=\"cart-page\" data-lw-cart data-demo=\"{(demo ? "true" : "false")}\"><h1>Your cart</h1><p class=\"muted\" role=\"status\">Loading your cart…</p>" +
        "<noscript><p>The cart needs JavaScript. Please turn it on to check out.</p></noscript></div>";

    /// <summary>The thanks page before commerce.js polls the order status.</summary>
    public static string ThanksShell() =>
        $"<div class=\"thanks-page\" data-lw-thanks><h1>Confirming your payment…</h1><p role=\"status\" aria-live=\"polite\">This usually takes a few seconds. Please keep this page open.</p>" +
        $"<p><a class=\"button button--secondary\" href=\"{ShopRules.ShopPath}\">Continue shopping</a></p></div>";
}
