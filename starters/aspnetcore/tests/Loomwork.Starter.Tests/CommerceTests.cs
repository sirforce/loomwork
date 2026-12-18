using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Cms;
using Loomwork.Starter.Commerce;
using Loomwork.Starter.Demo;
using Loomwork.Starter.Rendering;

namespace Loomwork.Starter.Tests;

/// <summary>Commerce (spec 057): money, the variant picker, JSON-LD, the site's commerce routes, the demo rule, CSP, nav and privacy.</summary>
public sealed class CommerceTests
{
    // ---------------------------------------------------------------- fixtures

    private const string GiftCard = """
    { "id": 1, "slug": "gift-card", "title": "Gift card", "summary": "A dinner for two, or more.",
      "images": [{ "url": "https://img.example/gift.jpg", "alt": "Gift card" }],
      "category": { "slug": "gifts", "title": "Gifts" },
      "price_range": { "min": 5000, "max": 10000, "currency": "USD" },
      "variants": [
        { "sku": "GC-50", "title": "$50", "options": { "amount": "$50" }, "price": 5000, "compare_at_price": null, "currency": "USD", "in_stock": true, "stock": 20, "image": null },
        { "sku": "GC-100", "title": "$100", "options": { "amount": "$100" }, "price": 10000, "compare_at_price": 12000, "currency": "USD", "in_stock": false, "stock": 0, "image": null } ] }
    """;

    private const string Coffee = """
    { "id": 2, "slug": "ethiopia-guji", "title": "Ethiopia Guji", "summary": null, "images": [], "category": null,
      "price_range": { "min": 1800, "max": 5200, "currency": "USD" },
      "variants": [
        { "sku": "EO-340-WB", "title": "340 g / Whole bean", "options": { "size": "340 g", "grind": "Whole bean" }, "price": 1800, "compare_at_price": null, "currency": "USD", "in_stock": false, "stock": 0, "image": null },
        { "sku": "EO-340-G", "title": "340 g / Ground", "options": { "size": "340 g", "grind": "Ground" }, "price": 1800, "compare_at_price": null, "currency": "USD", "in_stock": true, "stock": 3, "image": "https://img.example/ground.jpg" },
        { "sku": "EO-1K-WB", "title": "1 kg / Whole bean", "options": { "size": "1 kg", "grind": "Whole bean" }, "price": 5200, "compare_at_price": null, "currency": "USD", "in_stock": true, "stock": null, "image": null } ] }
    """;

    private const string AllProviders = "\"stripe\", \"paypal\", \"shopify\", \"amazon_pay\"";

    private static Product P(string json) => JsonSerializer.Deserialize<Product>(json, CommerceJson.Options)!;

    private static string QuoteJson(bool testMode, string providers) => $$"""
    { "data": { "currency": "USD", "subtotal": 5000, "lines": [{ "sku": "GC-50", "quantity": 1, "unit_price": 5000, "total": 5000, "title": "Gift card", "variant_title": "$50", "image": null, "product_slug": "gift-card" }],
      "problems": [], "providers": [{{providers}}], "test_mode": {{(testMode ? "true" : "false")}} } }
    """;

    /// <summary>The CMS has a landing page at /shop ("Shop coffee"), as Ember &amp; Oak does.</summary>
    private static (int, string)? ShopLandingPage(string method, string path) => (method, path.Split('?')[0]) switch
    {
        ("GET", "/v2/pages/landing-page/") => (200, """{ "data": [{ "slug": "shop", "page_type": "landing-page", "fields": { "title": "Shop coffee", "headline": "Shop coffee" } }], "meta": { "count": 1, "previous_page": null, "next_page": null } }"""),
        ("GET", "/v2/pages/landing-page/shop/") => (200, """{ "data": { "slug": "shop", "page_type": "landing-page", "fields": { "title": "Shop coffee", "headline": "Shop coffee" } } }"""),
        _ => null,
    };

    /// <summary>A site whose API has a catalog (gift card, coffee) and answers quotes and checkouts.</summary>
    private static StubSite Shop(bool testMode = true, string providers = AllProviders, bool demo = true,
        Func<string, (int, string)>? checkout = null, bool landingPage = false)
    {
        var site = new StubSite(demo ? [("LOOMWORK_DEMO", "true"), ("SITE_URL", "https://shop.example")] : [("SITE_URL", "https://shop.example")]);
        site.Api.Handle = (method, path, body) => (landingPage ? ShopLandingPage(method, path) : null) ?? (method, path.Split('?')[0]) switch
        {
            ("GET", "/v2/commerce/products/") => (200, $$"""{ "data": [{{GiftCard}}, {{Coffee}}], "meta": { "count": 2, "previous_page": null, "next_page": null } }"""),
            ("GET", "/v2/commerce/products/gift-card/") => (200, $$"""{ "data": {{GiftCard.TrimEnd()[..^1]}}, "description": "<p>Printed on heavy card.</p>", "related": [] } }"""),
            ("GET", var p) when p.StartsWith("/v2/commerce/products/") => (404, """{ "code": "NOT_FOUND", "message": "Not found" }"""),
            ("POST", "/v2/commerce/quote/") => (200, QuoteJson(testMode, providers)),
            ("POST", "/v2/commerce/checkout/") => checkout?.Invoke(body) ?? (201, """{ "data": { "order_id": "ord_1", "token": "tok_abcdefgh", "provider": "stripe", "redirect_url": "https://checkout.stripe.com/c/pay/cs_test_1" } }"""),
            ("POST", "/v2/commerce/checkout/paypal/capture/") => (200, """{ "data": { "status": "paid" } }"""),
            ("GET", "/v2/commerce/orders/ord_1/status/") => (200, """{ "data": { "status": "paid", "test_mode": true } }"""),
            ("GET", var p) when p.StartsWith("/v2/commerce/orders/") => (404, """{ "code": "NOT_FOUND", "message": "Not found" }"""),
            _ => null,
        };
        return site;
    }

    private static async Task<(int Status, JsonNode Body, HttpResponseMessage Res)> PostJson(HttpClient client, string path, string json)
    {
        var res = await client.PostAsync(path, new StringContent(json, Encoding.UTF8, "application/json"));
        return ((int)res.StatusCode, JsonNode.Parse(await res.Content.ReadAsStringAsync())!, res);
    }

    private static string Csp(HttpResponseMessage res) => res.Headers.GetValues("Content-Security-Policy").Single();

    private const string OneGiftCard = """{ "provider": "stripe", "lines": [{ "sku": "GC-50", "quantity": 1 }] }""";

    // ---------------------------------------------------------------- money

    [Theory]
    [InlineData(1850, "USD", "$18.50")]
    [InlineData(5000, "usd", "$50.00")]
    [InlineData(500, "JPY", "¥500")]
    [InlineData(1999, "EUR", "€19.99")]
    [InlineData(1999, "GBP", "£19.99")]
    public void Formats_minor_units_in_the_currency(long minor, string currency, string expected) =>
        Assert.Equal(expected, Money.Format(minor, currency, "en"));

    [Fact]
    public void Converts_minor_units_to_major_units_and_ranges()
    {
        Assert.Equal(2, Money.Digits("USD"));
        Assert.Equal(0, Money.Digits("JPY"));
        Assert.Equal(3, Money.Digits("KWD"));
        Assert.Contains("1.500", Money.Format(1500, "KWD", "en"));
        Assert.Equal("18.50", Money.ToMajorString(1850, "USD"));
        Assert.Equal("500", Money.ToMajorString(500, "JPY"));
        Assert.Equal(18.5m, Money.ToMajor(1850, "USD"));
        Assert.Equal("$18.00 to $52.00", Money.FormatRange(new PriceRange(1800, 5200, "USD")));
        Assert.Equal("$35.00", Money.FormatRange(new PriceRange(3500, 3500, "USD")));
        Assert.Equal("", Money.FormatRange(null));
    }

    // ---------------------------------------------------------------- variant picker

    [Fact]
    public void The_variant_picker_finds_variants_and_keeps_the_selection_possible()
    {
        var v = P(Coffee).Variants;
        var axes = VariantPicker.OptionAxes(v);
        Assert.Equal(["size", "grind"], axes.Select(a => a.Name));
        Assert.Equal(["340 g", "1 kg"], axes[0].Values);

        // The first variant in stock by default; ?sku= wins.
        Assert.Equal("EO-340-G", VariantPicker.Find(v, VariantPicker.InitialSelection(v, null))!.Sku);
        Assert.Equal("EO-340-WB", VariantPicker.Find(v, VariantPicker.InitialSelection(v, "EO-340-WB"))!.Sku);

        // 1 kg exists only as whole bean: switching to it keeps the picker on a real variant.
        var next = VariantPicker.SelectOption(v, new() { ["size"] = "340 g", ["grind"] = "Ground" }, "size", "1 kg");
        Assert.Equal("EO-1K-WB", VariantPicker.Find(v, next)!.Sku);

        var states = VariantPicker.OptionStates(v, new() { ["size"] = "340 g", ["grind"] = "Ground" }, "grind");
        Assert.Equal("available", states["Ground"]);
        Assert.Equal("sold_out", states["Whole bean"]);
        Assert.Equal("unavailable", VariantPicker.OptionStates(v, new() { ["size"] = "1 kg", ["grind"] = "Whole bean" }, "grind")["Ground"]);

        Assert.Equal("Only 3 left", VariantPicker.AvailabilityLabel(v[1]));
        Assert.Equal("Sold out", VariantPicker.AvailabilityLabel(v[0]));
        Assert.Equal("In stock", VariantPicker.AvailabilityLabel(v[2]));
        Assert.Equal("Unavailable", VariantPicker.AvailabilityLabel(null));
        Assert.Equal(3, VariantPicker.MaxQuantity(v[1]));
        Assert.Equal(99, VariantPicker.MaxQuantity(v[2]));
        Assert.Equal(0, VariantPicker.MaxQuantity(v[0]));
    }

    // ---------------------------------------------------------------- JSON-LD and markup

    [Fact]
    public void Product_json_ld_has_one_offer_per_variant_in_major_units()
    {
        var ld = ShopRules.ProductJsonLd(P(GiftCard), "https://shop.example/shop/gift-card", "Harbor Table", demo: true);
        Assert.Equal("Product", (string?)ld["@type"]);
        Assert.Equal("Gift card", (string?)ld["name"]);
        Assert.Equal("Gifts", (string?)ld["category"]);
        Assert.Equal("Harbor Table", (string?)ld["brand"]!["name"]);
        Assert.Contains("not for sale", (string?)ld["description"]);
        var offers = ld["offers"]!.AsArray();
        Assert.Equal(2, offers.Count);
        Assert.Equal("Offer", (string?)offers[0]!["@type"]);
        Assert.Equal("50.00", (string?)offers[0]!["price"]);
        Assert.Equal("USD", (string?)offers[0]!["priceCurrency"]);
        Assert.Equal("https://schema.org/InStock", (string?)offers[0]!["availability"]);
        Assert.Equal("https://schema.org/OutOfStock", (string?)offers[1]!["availability"]);
        Assert.Equal("https://shop.example/shop/gift-card?sku=GC-100", (string?)offers[1]!["url"]);
        Assert.DoesNotContain("not for sale", (string?)ShopRules.ProductJsonLd(P(GiftCard), "https://x", null, demo: false)["description"]);
    }

    private const string CreditedCoffee = """
    { "id": 3, "slug": "ethiopia-guji", "title": "Ethiopia Guji", "summary": null, "category": null,
      "images": [
        { "url": "https://media.example/guji.jpg", "alt": "A bag of coffee", "width": 1600, "height": 1067, "credit": "Photo: Ana Ruiz",
          "creator": "Ana Ruiz", "creator_url": "https://ana.example", "license": "CC BY 4.0",
          "license_url": "https://creativecommons.org/licenses/by/4.0/", "acquire_license_page": "https://ana.example/licensing" },
        { "url": "https://media.example/guji-2.jpg", "alt": "", "credit": "Loomwork", "creator": "Loomwork" },
        { "url": "https://media.example/guji-3.jpg", "alt": "Beans" } ],
      "price_range": { "min": 1800, "max": 5200, "currency": "USD" },
      "variants": [
        { "sku": "W", "title": "340 g", "options": { "size": "340 g" }, "price": 1800, "compare_at_price": null, "currency": "USD", "in_stock": true, "image": "https://media.example/guji.jpg" },
        { "sku": "K", "title": "1 kg", "options": { "size": "1 kg" }, "price": 5200, "compare_at_price": null, "currency": "USD", "in_stock": true, "image": "https://media.example/guji-1k.jpg" } ] }
    """;

    /// <summary>The same output as the TypeScript core's <c>productJsonLd</c> / <c>imageObjectLd</c> (spec 063), property order included.</summary>
    [Fact]
    public void Product_json_ld_gives_credited_images_as_image_objects_and_the_others_as_urls()
    {
        var ld = ShopRules.ProductJsonLd(P(CreditedCoffee), "https://shop.example/shop/ethiopia-guji", null, demo: false);
        Assert.Equal(
            """[{"@type":"ImageObject","contentUrl":"https://media.example/guji.jpg","url":"https://media.example/guji.jpg","width":1600,"height":1067,"caption":"A bag of coffee","creditText":"Photo: Ana Ruiz","creator":{"@type":"Person","name":"Ana Ruiz","url":"https://ana.example"},"license":"https://creativecommons.org/licenses/by/4.0/","acquireLicensePage":"https://ana.example/licensing"},{"@type":"ImageObject","contentUrl":"https://media.example/guji-2.jpg","url":"https://media.example/guji-2.jpg","creditText":"Loomwork","creator":{"@type":"Organization","name":"Loomwork"}},"https://media.example/guji-3.jpg","https://media.example/guji-1k.jpg"]""",
            ld["image"]!.ToJsonString(CommerceJson.Options));
        // without credits or size, an image stays a plain URL
        Assert.Equal("\"https://media.example/a.jpg\"", ShopRules.ImageObjectLd(new CommerceImage { Url = "https://media.example/a.jpg", Alt = "A" }).ToJsonString());
        Assert.Equal("\"https://media.example/a.jpg\"", ShopRules.ImageObjectLd(new CommerceImage { Url = "https://media.example/a.jpg", Credit = "  " }).ToJsonString());
        Assert.Equal("""{"@type":"ImageObject","contentUrl":"https://media.example/a.jpg","url":"https://media.example/a.jpg","width":800}""",
            ShopRules.ImageObjectLd(new CommerceImage { Url = "https://media.example/a.jpg", Width = 800 }).ToJsonString(CommerceJson.Options));
        Assert.Equal("""["https://img.example/gift.jpg"]""", ShopRules.ProductJsonLd(P(GiftCard), "https://x", null, demo: false)["image"]!.ToJsonString());
    }

    [Fact]
    public void The_product_page_renders_a_radio_variant_picker_with_prices_and_availability()
    {
        var html = CommerceHtml.ProductPage(P(Coffee), new ProductPageOptions("en", Demo: true, Sku: null));
        Assert.Contains("<fieldset class=\"product__option\" data-lw-option=\"size\"><legend>Size</legend>", html);
        Assert.Contains("<input type=\"radio\" name=\"opt-grind\" value=\"Ground\" id=\"opt-grind-1\" checked>", html);
        Assert.Contains("data-state=\"sold_out\"", html);
        Assert.Contains("<span data-lw-price>$18.00</span>", html);
        Assert.Contains("data-lw-availability>Only 3 left<", html);
        Assert.Contains("max=\"3\"", html);
        Assert.Contains("value=\"EO-340-G\" data-lw-sku", html);
        Assert.Contains("data-lw-product-data", html);
        Assert.Contains(DemoNotices.InlineText, html);
        Assert.Contains("src=\"https://img.example/ground.jpg\"", html);
        Assert.DoesNotContain("<script>", html);
    }

    [Fact]
    public void Product_data_in_the_page_cannot_break_out_of_its_script_element()
    {
        var p = P(GiftCard.Replace("\"Gift card\", \"summary\"", "\"</script><script>alert(1)</script>\", \"summary\""));
        var html = CommerceHtml.ProductPage(p, new ProductPageOptions("en", Demo: false, Sku: null));
        Assert.DoesNotContain("</script><script>alert(1)", html);
        Assert.Contains("\\u003c/script\\u003e", html);
    }

    [Fact]
    public void The_shop_list_has_a_category_filter_and_pagination()
    {
        var html = CommerceHtml.ShopList(new ShopListOptions([P(GiftCard)], new PageMeta(30, 1, 3), 2,
            [new ProductCategory("gifts", "Gifts"), new ProductCategory("books", "Books")], "gifts", "en", Demo: false));
        Assert.Contains("<a href=\"/shop?category=gifts\" aria-current=\"page\">Gifts</a>", html);
        Assert.Contains("<a rel=\"prev\" href=\"/shop?category=gifts\">Previous</a>", html);
        Assert.Contains("<a rel=\"next\" href=\"/shop?category=gifts&amp;page=3\">Next</a>", html);
        Assert.Contains("$50.00 to $100.00", html);
        Assert.DoesNotContain("demo-notice", html);
    }

    // ---------------------------------------------------------------- the demo rule

    [Fact]
    public void Demo_sites_show_checkout_buttons_only_in_test_mode()
    {
        static Quote Q(bool test) => new()
        {
            Currency = "USD", Subtotal = 5000, Providers = ["stripe", "paypal"], TestMode = test,
            Lines = [new QuoteLine { Sku = "GC-50", Quantity = 1, UnitPrice = 5000, Total = 5000, Title = "Gift card" }],
        };
        var live = ShopRules.CheckoutView(Q(false), demo: true);
        Assert.Empty(live.Providers);
        Assert.True(live.DemoNotice);
        Assert.Equal(ShopRules.LiveInDemoNotice, live.Blocked);

        var test = ShopRules.CheckoutView(Q(true), demo: true);
        Assert.Equal(["stripe", "paypal"], test.Providers);
        Assert.Contains(test.Instructions, i => i.Contains("4242 4242 4242 4242"));
        Assert.Contains(test.Instructions, i => i.Contains("PayPal sandbox buyer account"));
        Assert.Equal("Demo store: nothing here is real or for sale. Checkout runs in the payment providers’ test mode, so no real payment is possible.", ShopRules.DemoStoreNotice);

        Assert.Equal(["stripe", "paypal"], ShopRules.CheckoutView(Q(false), demo: false).Providers);
        var problem = Q(true) with { Problems = [new QuoteProblem { Sku = "GC-50", Code = "OUT_OF_STOCK", Available = 2 }] };
        Assert.Empty(ShopRules.CheckoutView(problem, demo: true).Providers);
        Assert.Equal("Only 2 left. Lower the quantity to 2 to continue.", ShopRules.ProblemMessage(problem.Problems[0]));
    }

    [Fact]
    public void Buy_links_to_the_shop_are_not_sent_to_the_demo_page_when_commerce_is_on()
    {
        var off = new RenderContext { Demo = true };
        var on = new RenderContext { Demo = true, Commerce = true };
        Assert.Equal("/demo", off.ActionHref("Buy now", "/shop/gift-card"));
        Assert.Equal("/shop/gift-card", on.ActionHref("Buy now", "/shop/gift-card"));
        Assert.Equal("/shop", on.ActionHref("Shop now", "/shop"));
        Assert.Equal("/demo", on.ActionHref("Book a table", "/book"));
    }

    // ---------------------------------------------------------------- the site's routes

    [Fact]
    public async Task Quote_forwards_to_the_api_with_the_server_held_key_and_validates_input()
    {
        await using var site = Shop();
        var client = site.Client();
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/commerce/quote") { Content = new StringContent("""{ "lines": [{ "sku": "GC-50", "quantity": 1 }] }""", Encoding.UTF8, "application/json") };
        req.Headers.Add("X-Forwarded-For", "203.0.113.9");
        req.Headers.UserAgent.ParseAdd("TestBrowser/1.0");
        var res = await client.SendAsync(req);
        var body = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.True((bool)body["ok"]!);
        Assert.Equal(5000, (int)body["quote"]!["subtotal"]!);
        Assert.Equal("stripe", (string?)body["quote"]!["providers"]![0]);
        Assert.True((bool)body["quote"]!["test_mode"]!);
        Assert.Contains("no-store", res.Headers.CacheControl!.ToString());
        var i = site.Api.Calls.FindLastIndex(c => c.Path == "/v2/commerce/quote/");
        Assert.Equal("""{"lines":[{"sku":"GC-50","quantity":1}]}""", site.Api.Calls[i].Body);
        Assert.Equal("Bearer cms_read_x", site.Api.Headers[i].Authorization!.ToString());
        Assert.Equal("203.0.113.9", site.Api.Headers[i].GetValues("X-Forwarded-For").Single());
        Assert.Equal("203.0.113.9", site.Api.Headers[i].GetValues("X-Loomwork-Visitor-IP").Single());
        Assert.Contains("TestBrowser/1.0", site.Api.Headers[i].UserAgent.ToString());

        var before = site.Api.Calls.Count;
        foreach (var bad in new[] { "{}", "not json", """{ "lines": [{ "sku": "GC-50", "quantity": 0 }] }""", """{ "lines": [{ "sku": "<x>", "quantity": 1 }] }""", """{ "lines": [{ "sku": "GC-50", "quantity": 1.5 }] }""" })
            Assert.Equal(400, (await PostJson(client, "/api/commerce/quote", bad)).Status);
        Assert.Equal(before, site.Api.Calls.Count);

        var empty = await PostJson(client, "/api/commerce/quote", """{ "lines": [] }""");
        Assert.Equal(200, empty.Status);
        Assert.Empty(empty.Body["quote"]!["lines"]!.AsArray());
        Assert.Equal(before, site.Api.Calls.Count);
    }

    [Fact]
    public async Task Checkout_sends_this_sites_return_urls_and_passes_the_redirect_on()
    {
        await using var site = Shop();
        var (status, body, _) = await PostJson(site.Client(), "/api/commerce/checkout", """{ "provider": "stripe", "lines": [{ "sku": "GC-50", "quantity": 1 }], "email": "ada@example.com", "locale": "en" }""");
        Assert.Equal(200, status);
        Assert.Equal("https://checkout.stripe.com/c/pay/cs_test_1", (string?)body["checkout"]!["redirect_url"]);
        Assert.Equal("ord_1", (string?)body["checkout"]!["order_id"]);
        var sent = JsonNode.Parse(site.Api.Calls.Single(c => c.Path == "/v2/commerce/checkout/").Body)!;
        Assert.Equal("stripe", (string?)sent["provider"]);
        Assert.Equal("https://shop.example/shop/thanks?order={ORDER_ID}&token={TOKEN}", (string?)sent["success_url"]);
        Assert.Equal("https://shop.example/shop/cart", (string?)sent["cancel_url"]);
        Assert.Equal("ada@example.com", (string?)sent["email"]);
        Assert.Equal("en", (string?)sent["locale"]);

        Assert.Equal(400, (await PostJson(site.Client(), "/api/commerce/checkout", """{ "provider": "bitcoin", "lines": [{ "sku": "GC-50", "quantity": 1 }] }""")).Status);
    }

    [Fact]
    public async Task Checkout_refuses_unsafe_redirects_and_returns_paypal_details()
    {
        await using var http = Shop(checkout: _ => (201, """{ "data": { "order_id": "o", "token": "tok_abcdefgh", "provider": "stripe", "redirect_url": "javascript:alert(1)" } }"""));
        var bad = await PostJson(http.Client(), "/api/commerce/checkout", OneGiftCard);
        Assert.Equal(502, bad.Status);
        Assert.Equal("PROVIDER_ERROR", (string?)bad.Body["code"]);

        await using var paypal = Shop(checkout: _ => (201, """{ "data": { "order_id": "ord_1", "token": "tok_abcdefgh", "provider": "paypal", "redirect_url": null, "paypal_order_id": "PP-1", "client_id": "sb-client" } }"""));
        var pp = await PostJson(paypal.Client(), "/api/commerce/checkout", """{ "provider": "paypal", "lines": [{ "sku": "GC-50", "quantity": 1 }] }""");
        Assert.Equal(200, pp.Status);
        Assert.Equal("PP-1", (string?)pp.Body["checkout"]!["paypal_order_id"]);
        Assert.Equal("sb-client", (string?)pp.Body["checkout"]!["client_id"]);
        Assert.Null(pp.Body["checkout"]!["redirect_url"]);
    }

    [Theory]
    [InlineData(409, """{ "code": "QUOTE_CHANGED", "message": "x", "details": { "problems": [{ "sku": "GC-50", "code": "OUT_OF_STOCK", "available": 0 }] } }""", 409, "QUOTE_CHANGED")]
    [InlineData(422, """{ "code": "PROVIDER_NOT_ENABLED", "message": "x" }""", 422, "PROVIDER_NOT_ENABLED")]
    [InlineData(502, """{ "code": "PROVIDER_ERROR", "message": "Stripe is unavailable." }""", 502, "PROVIDER_ERROR")]
    [InlineData(429, """{ "code": "RATE_LIMITED", "message": "x" }""", 429, "RATE_LIMITED")]
    [InlineData(500, """{ "code": "INTERNAL", "message": "stack trace with secrets" }""", 502, "UNAVAILABLE")]
    public async Task Checkout_errors_are_mapped_for_the_browser(int apiStatus, string apiBody, int status, string code)
    {
        await using var site = Shop(checkout: _ => (apiStatus, apiBody));
        var r = await PostJson(site.Client(), "/api/commerce/checkout", OneGiftCard);
        Assert.Equal(status, r.Status);
        Assert.Equal(code, (string?)r.Body["code"]);
        Assert.False((bool)r.Body["ok"]!);
        Assert.False(string.IsNullOrEmpty((string?)r.Body["message"]));
        Assert.DoesNotContain("secrets", r.Body.ToJsonString());
        if (code == "QUOTE_CHANGED") Assert.Equal("OUT_OF_STOCK", (string?)r.Body["problems"]![0]!["code"]);
        if (code == "PROVIDER_ERROR") Assert.Equal("Stripe is unavailable.", (string?)r.Body["message"]);
    }

    [Fact]
    public async Task A_demo_site_refuses_checkout_unless_the_cms_is_in_test_mode()
    {
        await using var live = Shop(testMode: false);
        var r = await PostJson(live.Client(), "/api/commerce/checkout", OneGiftCard);
        Assert.Equal(403, r.Status);
        Assert.Equal("LIVE_MODE_IN_DEMO", (string?)r.Body["code"]);
        Assert.DoesNotContain(live.Api.Calls, c => c.Path == "/v2/commerce/checkout/");

        await using var test = Shop(testMode: true);
        Assert.Equal(200, (await PostJson(test.Client(), "/api/commerce/checkout", OneGiftCard)).Status);

        // A real (non-demo) site may take live payments.
        await using var real = Shop(testMode: false, demo: false);
        Assert.Equal(200, (await PostJson(real.Client(), "/api/commerce/checkout", OneGiftCard)).Status);
    }

    [Fact]
    public async Task Paypal_capture_and_order_status_are_proxied_with_validated_ids()
    {
        await using var site = Shop();
        var client = site.Client();
        var cap = await PostJson(client, "/api/commerce/paypal-capture", """{ "order_id": "ord_1", "token": "tok_abcdefgh" }""");
        Assert.Equal(200, cap.Status);
        Assert.Equal("paid", (string?)cap.Body["status"]);
        Assert.Equal("""{"order_id":"ord_1","token":"tok_abcdefgh"}""", site.Api.Calls.Single(c => c.Path == "/v2/commerce/checkout/paypal/capture/").Body);
        Assert.Equal(400, (await PostJson(client, "/api/commerce/paypal-capture", """{ "order_id": "../x", "token": "tok_abcdefgh" }""")).Status);

        var res = await client.GetAsync("/api/commerce/order-status?order=ord_1&token=tok_abcdefgh");
        var body = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        Assert.Equal("paid", (string?)body["status"]);
        Assert.True((bool)body["test_mode"]!);
        Assert.Contains(site.Api.Calls, c => c.Path == "/v2/commerce/orders/ord_1/status/");
        Assert.Contains("no-store", res.Headers.CacheControl!.ToString());
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/commerce/order-status?order=ord_1&token=x")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/commerce/order-status?order=ord_2&token=tok_abcdefgh")).StatusCode);
    }

    [Fact]
    public async Task Cross_site_posts_are_refused()
    {
        await using var site = Shop();
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/commerce/checkout") { Content = new StringContent(OneGiftCard, Encoding.UTF8, "application/json") };
        req.Headers.Add("Sec-Fetch-Site", "cross-site");
        Assert.Equal(HttpStatusCode.Forbidden, (await site.Client().SendAsync(req)).StatusCode);
        Assert.DoesNotContain(site.Api.Calls, c => c.Path == "/v2/commerce/checkout/");
    }

    // ---------------------------------------------------------------- pages, nav, CSP, privacy

    [Fact]
    public async Task With_a_catalog_the_shop_renders_and_the_nav_has_shop_and_the_cart()
    {
        await using var site = Shop();
        var client = site.Client();
        var privacy = await client.GetStringAsync("/privacy");
        Assert.Contains("<a href=\"/shop\"", privacy);
        Assert.Contains(">Shop</a>", privacy);
        Assert.Contains("class=\"cart-link\"", privacy);
        Assert.Contains("/js/commerce.js", privacy);

        var list = await client.GetStringAsync("/shop");
        Assert.Contains("data-lw-shop", list);
        Assert.Contains("Ethiopia Guji", list);
        Assert.Contains(ShopRules.DemoStoreNotice, WebUtility.HtmlDecode(list));
        Assert.Contains("<title>Shop | Northlight Studio (Loomwork demo)</title>", list);

        var product = await client.GetAsync("/shop/gift-card?sku=GC-100");
        var html = await product.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, product.StatusCode);
        Assert.Contains("Printed on heavy card.", html);
        Assert.Contains("\"@type\":\"Offer\"", WebUtility.HtmlDecode(html));
        Assert.Contains("value=\"$100\" id=\"opt-amount-1\" checked", html);
        Assert.Contains("<title>Gift card | Northlight Studio (Loomwork demo)</title>", html);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/shop/nope")).StatusCode);

        var cart = await client.GetStringAsync("/shop/cart");
        Assert.Contains("data-lw-cart data-demo=\"true\"", cart);
        Assert.Contains("noindex", cart);
        var thanks = await client.GetStringAsync("/shop/thanks?order=ord_1&token=tok_abcdefgh");
        Assert.Contains("data-lw-thanks", thanks);
        Assert.Contains("noindex", thanks);
        Assert.DoesNotContain("cms_read_", list + html + cart + thanks);
    }

    [Fact]
    public async Task Category_and_page_queries_are_passed_on_and_vary_the_cache()
    {
        await using var site = Shop();
        var client = site.Client();
        await client.GetStringAsync("/shop");
        var filtered = await client.GetStringAsync("/shop?category=gifts&page=2");
        Assert.Contains(site.Api.Calls, c => c.Path == "/v2/commerce/products/");
        Assert.Contains("noindex", filtered);
        var calls = site.Api.Calls.Count(c => c.Path == "/v2/commerce/products/");
        await client.GetStringAsync("/shop?category=books");
        Assert.True(site.Api.Calls.Count(c => c.Path == "/v2/commerce/products/") > calls);
    }

    [Fact]
    public async Task Without_a_catalog_shop_paths_stay_content_and_there_is_no_cart()
    {
        await using var site = new StubSite(("LOOMWORK_DEMO", "true"));
        site.Api.Handle = (m, p, _) => ShopLandingPage(m, p);
        var client = site.Client();
        var res = await client.GetAsync("/shop");
        var html = await res.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Contains("Shop coffee", html);
        Assert.DoesNotContain("data-lw-shop", html);
        Assert.DoesNotContain("cart-link", html);
        Assert.DoesNotContain("commerce.js", html);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/shop/cart")).StatusCode);
    }

    [Fact]
    public async Task A_cms_page_at_shop_does_not_turn_on_the_cart_and_the_catalog_does_not_duplicate_it()
    {
        await using var site = Shop(landingPage: true);
        var html = await site.Client().GetStringAsync("/privacy");
        var header = Regex.Match(html, "<nav class=\"site-nav\".*?</nav>", RegexOptions.Singleline).Value;
        Assert.Single(Regex.Matches(header, "<li><a href=\"/shop\"[^>]*>"));
        Assert.Contains(">Shop coffee</a>", html);
        Assert.Contains("class=\"cart-link\"", html);
        Assert.Contains("data-lw-shop", await site.Client().GetStringAsync("/shop"));
    }

    [Fact]
    public async Task Provider_csp_sources_are_added_on_the_cart_page_only_for_enabled_providers()
    {
        await using var all = Shop();
        var cart = Csp(await all.Client().GetAsync("/shop/cart"));
        Assert.Contains("https://www.sandbox.paypal.com", cart);
        Assert.Contains("https://static-na.payments-amazon.com", cart);
        Assert.Matches("script-src [^;]*https://www.paypal.com", cart);
        Assert.Matches("frame-src [^;]*https://www.paypal.com", cart);
        Assert.Matches("connect-src [^;]*https://static-eu.payments-amazon.com", cart);
        Assert.Matches("img-src [^;]*https://www.paypalobjects.com", cart);
        foreach (var path in new[] { "/shop", "/shop/gift-card", "/privacy", "/shop/thanks" })
        {
            var csp = Csp(await all.Client().GetAsync(path));
            Assert.DoesNotContain("paypal", csp);
            Assert.DoesNotContain("amazon", csp);
        }

        await using var stripe = Shop(providers: "\"stripe\", \"shopify\"");
        var only = Csp(await stripe.Client().GetAsync("/shop/cart"));
        Assert.DoesNotContain("paypal", only);
        Assert.DoesNotContain("amazon", only);

        await using var none = new StubSite();
        Assert.DoesNotContain("paypal", Csp(await none.Client().GetAsync("/shop/cart")));

        Assert.Contains("https://www.paypalobjects.com", ShopRules.CspSources(["paypal"]).Script);
        Assert.Empty(ShopRules.CspSources(["stripe", "shopify"]).Script);
    }

    [Fact]
    public async Task The_privacy_page_explains_the_cart_and_provider_payments_when_commerce_is_on()
    {
        await using var site = Shop();
        var html = WebUtility.HtmlDecode(await site.Client().GetStringAsync("/privacy"));
        Assert.Contains("local storage (strictly functional", html);
        Assert.Contains("checkout happens on the payment provider’s own page", html);

        var plain = SitePages.Privacy(new SiteInfo { Name = "X" }, LaunchTests.Options(), "/privacy");
        Assert.DoesNotContain("strictly functional", plain);
        Assert.Contains("nothing stored in your browser", plain);
    }
}
