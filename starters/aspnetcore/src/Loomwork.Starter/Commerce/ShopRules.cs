using System.Text.Json;
using Loomwork.Client;
using System.Text.Json.Nodes;

namespace Loomwork.Starter.Commerce;

/// <summary>What checkout shows: the demo notice, test instructions, provider buttons, or why there are none.</summary>
public sealed record CheckoutView(bool DemoNotice, IReadOnlyList<string> Instructions, IReadOnlyList<string> Providers, string? Blocked, bool TestMode);

/// <summary>Content-Security-Policy sources a set of providers needs.</summary>
public sealed record CommerceCspSources(IReadOnlyList<string> Script, IReadOnlyList<string> Frame, IReadOnlyList<string> Connect, IReadOnlyList<string> Img);

/// <summary>
/// The shop's rules, shared by the pages and the site's commerce routes (and mirrored in wwwroot/js/commerce.js):
/// paths, quote problem messages, the demo safety rule, provider test instructions, Product JSON-LD, CSP sources and
/// privacy text.
/// </summary>
public static class ShopRules
{
    public const string ShopPath = "/shop";
    public const string CartPath = "/shop/cart";
    public const string ThanksPath = "/shop/thanks";
    public const int PageSize = 12;

    public static readonly IReadOnlyList<string> ProviderIds = ["stripe", "paypal", "shopify", "amazon_pay"];

    /// <summary>Slugs the site serves under /shop/ itself, so a product can't shadow them.</summary>
    public static readonly IReadOnlySet<string> ReservedSlugs = new HashSet<string> { "cart", "thanks" };

    public static string ProductPath(string slug) => $"{ShopPath}/{Uri.EscapeDataString(slug)}";

    public static bool IsShopPath(string path) => path == ShopPath || path.StartsWith(ShopPath + "/", StringComparison.Ordinal);

    /// <summary>A link that goes to the shop (so demo sites don't send it to /demo when commerce is on).</summary>
    public static bool IsShopLink(string? url) =>
        url is not null && (url == ShopPath || url.StartsWith(ShopPath + "/", StringComparison.Ordinal) || url.StartsWith(ShopPath + "?", StringComparison.Ordinal));

    /// <summary>The success and cancel URLs sent with a checkout; the API fills in <c>{ORDER_ID}</c> and <c>{TOKEN}</c>.</summary>
    public static (string Success, string Cancel) CheckoutUrls(string siteUrl)
    {
        var b = siteUrl.TrimEnd('/');
        return ($"{b}{ThanksPath}?order={{ORDER_ID}}&token={{TOKEN}}", $"{b}{CartPath}");
    }

    // ---------------------------------------------------------------- quote problems

    public static string ProblemMessage(QuoteProblem p) => p.Code switch
    {
        "UNKNOWN_SKU" => "This item is no longer available. Please remove it.",
        "ARCHIVED" => "This product is no longer sold. Please remove it.",
        "OUT_OF_STOCK" => p.Available is > 0 ? $"Only {p.Available} left. Lower the quantity to {p.Available} to continue." : "Out of stock. Please remove it to continue.",
        "QUANTITY" => p.Available is > 0 ? $"You can buy up to {p.Available} of this item." : p.Message ?? "Please change the quantity of this item.",
        "MIXED_CURRENCY" => "Your cart has items priced in different currencies. Please check out items in one currency at a time.",
        _ => p.Message ?? "Please check this item.",
    };

    public static bool CanCheckout(Quote? q) => q is not null && q.Lines.Count > 0 && q.Problems.Count == 0;

    // ---------------------------------------------------------------- providers, test mode, the demo rule

    public static readonly IReadOnlyDictionary<string, string> ProviderLabels = new Dictionary<string, string>
    {
        ["stripe"] = "Pay by card (Stripe)",
        ["paypal"] = "PayPal",
        ["shopify"] = "Check out with Shopify",
        ["amazon_pay"] = "Amazon Pay",
    };

    public const string DemoStoreNotice =
        "Demo store: nothing here is real or for sale. Checkout runs in the payment providers’ test mode, so no real payment is possible.";

    public static readonly IReadOnlyDictionary<string, string> ProviderTestInstructions = new Dictionary<string, string>
    {
        ["stripe"] = "Stripe: use the test card 4242 4242 4242 4242, any future expiry date and any CVC.",
        ["paypal"] = "PayPal: sign in with a PayPal sandbox buyer account (from the PayPal developer dashboard).",
        ["shopify"] = "Shopify: the store is a development store with test payments; use Shopify’s test card (Bogus Gateway: card number 1).",
        ["amazon_pay"] = "Amazon Pay: sign in with an Amazon Pay sandbox buyer account (from Seller Central’s Integration Central).",
    };

    public const string LiveInDemoNotice =
        "Checkout is switched off: this demo store’s payment providers are not in test mode, and a demo must never take real payments.";

    /// <summary>
    /// Which checkout buttons to show. On a demo site, buttons appear only when the CMS says the environment is in
    /// test mode; otherwise none are rendered and the notice explains why. Cart problems also hide the buttons.
    /// </summary>
    public static CheckoutView CheckoutView(Quote? quote, bool demo)
    {
        var testMode = quote?.TestMode == true;
        var providers = quote?.Providers ?? [];
        IReadOnlyList<string> instructions = testMode ? providers.Select(p => ProviderTestInstructions.GetValueOrDefault(p, "")).Where(s => s.Length > 0).ToList() : [];
        if (demo && !testMode) return new(true, [], [], LiveInDemoNotice, testMode);
        if (!CanCheckout(quote)) return new(demo, instructions, [], null, testMode);
        if (providers.Count == 0) return new(demo, instructions, [], "Checkout is not available right now.", testMode);
        return new(demo, instructions, providers, null, testMode);
    }

    // ---------------------------------------------------------------- JSON-LD

    /// <summary><c>Product</c> with one <c>Offer</c> per variant (price in major units, ISO currency, availability, url with ?sku=).</summary>
    /// <summary>
    /// A product page's head tags (spec 062): the starter's own block (title, canonical on this site, JSON-LD with offers)
    /// completed from the product's resolved <c>seo</c> in the API: <c>og:type=product</c>, the image and its alt text, the
    /// X card, and the ready-made <c>product:price:*</c> meta tags. Without an API block the starter's block is unchanged.
    /// </summary>
    public static SeoBlock ProductSeo(SeoBlock own, JsonObject? apiSeo)
    {
        SeoBlock? api;
        try { api = apiSeo?.Deserialize<SeoBlock>(LoomworkJson.Options); }
        catch (JsonException) { api = null; }
        if (api is null) return own;
        var og = own.OpenGraph ?? new OpenGraph();
        var image = api.OpenGraph?.Image ?? og.Image;
        var alt = api.OpenGraph?.Image is not null ? api.OpenGraph.ImageAlt : og.ImageAlt;
        var tw = own.Twitter ?? new TwitterCard();
        return own with
        {
            OpenGraph = og with { Type = api.OpenGraph?.Type ?? "product", Image = image, ImageAlt = alt },
            Twitter = tw with
            {
                Card = image is null ? "summary" : "summary_large_image",
                Image = api.Twitter?.Image ?? image,
                ImageAlt = api.Twitter?.ImageAlt ?? alt,
            },
            MetaTags = api.MetaTags,
        };
    }

    private static string? LdText(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();

    /// <summary>Whether an image carries a credit or licence (not just its size).</summary>
    public static bool HasImageCredit(CommerceImage img) =>
        new[] { img.Credit, img.Creator, img.LicenseUrl, img.AcquireLicensePage }.Any(v => LdText(v) is not null);

    /// <summary>
    /// An image for JSON-LD (spec 063), the same object the API emits and the TypeScript core's <c>imageObjectLd</c>
    /// builds: a schema.org <c>ImageObject</c> (contentUrl, size, caption from the alt text, creditText, creator
    /// (Loomwork as an Organization, anyone else as a Person), license and acquireLicensePage, each only when known)
    /// when the image has a size, credit or licence; otherwise its URL.
    /// </summary>
    public static JsonNode ImageObjectLd(CommerceImage img)
    {
        int? width = img.Width > 0 ? img.Width : null;
        int? height = img.Height > 0 ? img.Height : null;
        if (width is null && height is null && !HasImageCredit(img)) return JsonValue.Create(img.Url)!;
        var node = new JsonObject { ["@type"] = "ImageObject", ["contentUrl"] = img.Url, ["url"] = img.Url };
        if (width is not null) node["width"] = width;
        if (height is not null) node["height"] = height;
        if (LdText(img.Alt) is { } caption) node["caption"] = caption;
        if (LdText(img.Credit) is { } credit) node["creditText"] = credit;
        if (LdText(img.Creator) is { } creator)
        {
            var c = new JsonObject
            {
                ["@type"] = string.Equals(creator, "loomwork", StringComparison.OrdinalIgnoreCase) ? "Organization" : "Person",
                ["name"] = creator,
            };
            if (LdText(img.CreatorUrl) is { } creatorUrl) c["url"] = creatorUrl;
            node["creator"] = c;
        }
        if (LdText(img.LicenseUrl) is { } license) node["license"] = license;
        if (LdText(img.AcquireLicensePage) is { } acquire) node["acquireLicensePage"] = acquire;
        return node;
    }

    public static JsonObject ProductJsonLd(Product p, string url, string? brand, bool demo)
    {
        var images = p.Images.Concat(p.Variants.Select(v => v.ImageDetails))
            .OfType<CommerceImage>().Where(i => !string.IsNullOrEmpty(i.Url)).DistinctBy(i => i.Url)
            .Select(ImageObjectLd).ToList();
        var description = string.Join(' ', new[] { p.Summary, demo ? "Fictitious product, shown for demonstration only; not for sale." : null }.Where(s => !string.IsNullOrEmpty(s)));
        var ld = new JsonObject
        {
            ["@context"] = "https://schema.org",
            ["@type"] = "Product",
            ["@id"] = $"{url}#product",
            ["name"] = p.Title,
            ["url"] = url,
        };
        if (description.Length > 0) ld["description"] = description;
        if (images.Count > 0) ld["image"] = new JsonArray(images.Select(i => (JsonNode?)i).ToArray());
        if (p.Category is not null) ld["category"] = p.Category.Title;
        if (!string.IsNullOrEmpty(brand)) ld["brand"] = new JsonObject { ["@type"] = "Brand", ["name"] = brand };
        if (p.Variants.Count == 1) ld["sku"] = p.Variants[0].Sku;
        ld["offers"] = new JsonArray(p.Variants.Select(v => (JsonNode?)new JsonObject
        {
            ["@type"] = "Offer",
            ["sku"] = v.Sku,
            ["name"] = v.Title,
            ["price"] = Money.ToMajorString(v.Price, v.Currency),
            ["priceCurrency"] = v.Currency.ToUpperInvariant(),
            ["availability"] = v.InStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
            ["url"] = $"{url}?sku={Uri.EscapeDataString(v.Sku)}",
        }).ToArray());
        return ld;
    }

    // ---------------------------------------------------------------- privacy and CSP

    public const string CartPrivacy =
        "Your shopping cart: the products and quantities you add are kept in your browser’s local storage (strictly functional, needed for the cart to work). They stay on your device until checkout or until you empty the cart, and are sent to the site only to price the cart.";

    public const string CheckoutPrivacy =
        "Payments: checkout happens on the payment provider’s own page (or its payment window), so your card and payment details go to the provider, never to this site. The order (what you bought, the amount and the email and address you give the provider) is stored in the Loomwork CMS to fulfil it.";

    public static readonly IReadOnlyList<string> PaypalHosts = ["https://www.paypal.com", "https://www.sandbox.paypal.com"];
    public const string PaypalObjects = "https://www.paypalobjects.com";
    public static readonly IReadOnlyList<string> AmazonPayHosts = ["https://static-na.payments-amazon.com", "https://static-eu.payments-amazon.com", "https://static-fe.payments-amazon.com"];

    /// <summary>
    /// Sources each provider's front end needs. Stripe and Shopify redirect to their hosted checkout (a navigation),
    /// so they need none; PayPal loads its JS SDK and buttons; Amazon Pay loads checkout.js.
    /// </summary>
    public static CommerceCspSources CspSources(IEnumerable<string> providers)
    {
        var set = providers.ToHashSet();
        List<string> script = [], frame = [], connect = [], img = [];
        if (set.Contains("paypal"))
        {
            script.AddRange(PaypalHosts);
            frame.AddRange(PaypalHosts);
            connect.AddRange(PaypalHosts);
            img.Add(PaypalObjects);
            script.Add(PaypalObjects);
        }
        if (set.Contains("amazon_pay"))
        {
            script.AddRange(AmazonPayHosts);
            connect.AddRange(AmazonPayHosts);
            img.AddRange(AmazonPayHosts);
        }
        return new(script, frame, connect, img);
    }
}
