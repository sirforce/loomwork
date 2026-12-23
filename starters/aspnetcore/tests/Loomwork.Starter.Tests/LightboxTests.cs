using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loomwork.Starter.Commerce;
using Loomwork.Starter.Rendering;
using Loomwork.Starter.Security;

namespace Loomwork.Starter.Tests;

/// <summary>
/// Image lightbox: the server-side markup (<see cref="Lightbox"/>, same rules as the JavaScript starters' lightbox.ts),
/// where the renderers use it, the browser script (wwwroot/js/lightbox.js) and the unchanged Content-Security-Policy.
/// </summary>
public sealed partial class LightboxTests
{
    private static RenderContext Ctx(params (string Url, int W, int H)[] sizes) =>
        new() { Images = new ImageCatalog(sizes.ToDictionary(s => s.Url, s => (s.W, s.H))) };

    // ---------------------------------------------------------------- sources

    [Fact]
    public void Parses_srcset_candidates_including_urls_with_commas_and_no_descriptor()
    {
        Assert.Equal([new SrcsetCandidate("/a.jpg", 640, null), new SrcsetCandidate("/b.jpg", 1280, null)], Lightbox.ParseSrcset("/a.jpg 640w, /b.jpg 1280w"));
        Assert.Equal(
            [new SrcsetCandidate("https://cdn.test/c_fill,w_400/x.jpg", null, 1), new SrcsetCandidate("https://cdn.test/c_fill,w_800/x.jpg", null, 2)],
            Lightbox.ParseSrcset("https://cdn.test/c_fill,w_400/x.jpg 1x, https://cdn.test/c_fill,w_800/x.jpg 2x"));
        Assert.Equal([new SrcsetCandidate("/only.jpg", null, 1)], Lightbox.ParseSrcset("/only.jpg"));
        Assert.Empty(Lightbox.ParseSrcset(""));
        Assert.Empty(Lightbox.ParseSrcset(null));
    }

    [Fact]
    public void Picks_the_largest_candidate_by_width_else_by_density()
    {
        Assert.Equal("/l.jpg", Lightbox.LargestCandidate("/s.jpg 320w, /l.jpg 1600w, /m.jpg 960w")?.Url);
        Assert.Equal("/b.jpg", Lightbox.LargestCandidate("/a.jpg, /b.jpg 3x, /c.jpg 2x")?.Url);
        Assert.Equal("/b.jpg", Lightbox.LargestCandidate("/a.jpg 1.5x, /b.jpg 2.5x")?.Url);
        Assert.Equal("/img?url=%2Fx.jpg&w=3840&q=75", Lightbox.LargestCandidate("/img?url=%2Fx.jpg&w=640&q=75 640w, /img?url=%2Fx.jpg&w=3840&q=75 3840w")?.Url);
        Assert.Null(Lightbox.LargestCandidate(""));
    }

    [Fact]
    public void Prefers_the_link_href_then_the_srcset_then_src()
    {
        Assert.Equal("/original.jpg", Lightbox.LargestSource("/s.jpg", "/l.jpg 2000w", "/original.jpg"));
        Assert.Equal("/l.jpg", Lightbox.LargestSource("/s.jpg", "/m.jpg 800w, /l.jpg 2000w"));
        Assert.Equal("/s.jpg", Lightbox.LargestSource("/s.jpg"));
        Assert.Equal("", Lightbox.LargestSource(null));
    }

    // ---------------------------------------------------------------- eligibility

    [Fact]
    public void Needs_alt_text_and_a_worthwhile_width_unless_forced()
    {
        Assert.True(Lightbox.Eligible("/a.jpg", "Harbour", (1600, 900)));
        Assert.True(Lightbox.Eligible("/a.jpg", "Harbour"));
        Assert.False(Lightbox.Eligible("/a.jpg", "", (1600, 900)));
        Assert.False(Lightbox.Eligible("/a.jpg", "  "));
        Assert.False(Lightbox.Eligible("/a.jpg", null));
        Assert.False(Lightbox.Eligible("/logo.png", "Logo", (120, 40)));
        Assert.True(Lightbox.Eligible("/icon.svg", "Diagram", (120, 40)));
        Assert.True(Lightbox.Eligible("/icon.svg?v=2", "Diagram", (120, 40)));
        Assert.True(Lightbox.Eligible("/a.jpg", "", always: true));
        Assert.False(Lightbox.Eligible(null, "Harbour"));
        Assert.False(Lightbox.Eligible("", "Harbour", always: true));
        // never a link to a script
        Assert.False(Lightbox.Eligible("javascript:alert(1)", "Harbour", always: true));
        Assert.False(Lightbox.Eligible(" JavaScript:alert(1)", "Harbour"));
    }

    // ---------------------------------------------------------------- markup

    [Fact]
    public void Builds_the_link_in_the_same_attribute_order_as_the_javascript_starters()
    {
        Assert.Equal(
            "<a class=\"lw-lightbox-link\" href=\"https://media.test/harbour.jpg\" data-lightbox=\"auto\" aria-label=\"Enlarge image: Harbour &quot;at&quot; dusk\" data-lightbox-width=\"2400\" data-lightbox-height=\"1600\" data-lightbox-group=\"gallery\" data-lightbox-caption=\"Dusk\" data-lightbox-credit=\"Photo: A. Lee\">",
            Lightbox.LinkOpen("https://media.test/harbour.jpg", "Harbour \"at\" dusk", (2400, 1600), group: "gallery", caption: "Dusk", credit: "Photo: A. Lee"));
        Assert.Equal(
            "<a class=\"lw-lightbox-link\" href=\"/d-large.svg\" data-lightbox aria-label=\"Enlarge image: Diagram\">",
            Lightbox.LinkOpen("/d-large.svg", "Diagram", always: true));
        Assert.Equal(
            "<a class=\"lw-lightbox-link\" href=\"/x.jpg?a=1&amp;b=2\" data-lightbox=\"auto\" aria-label=\"Enlarge image: &lt;b&gt; &amp; &#39;c&#39;\">",
            Lightbox.LinkOpen("/x.jpg?a=1&b=2", "<b> & 'c'"));
    }

    [Fact]
    public void Wraps_image_html_or_leaves_ineligible_images_alone()
    {
        var ctx = Ctx(("https://media.test/harbour.jpg", 2400, 1600), ("https://media.test/logo.png", 120, 40));
        Assert.Equal(
            "<a class=\"lw-lightbox-link\" href=\"https://media.test/harbour.jpg\" data-lightbox=\"auto\" aria-label=\"Enlarge image: Harbour &quot;at&quot; dusk\" data-lightbox-width=\"2400\" data-lightbox-height=\"1600\"><img src=\"x\"></a>",
            Lightbox.Link("<img src=\"x\">", "https://media.test/harbour.jpg", "Harbour \"at\" dusk", ctx));
        Assert.Equal("<img src=\"x\">", Lightbox.Link("<img src=\"x\">", "https://media.test/harbour.jpg", "", ctx));
        Assert.Equal("<img src=\"x\">", Lightbox.Link("<img src=\"x\">", "https://media.test/logo.png", "Logo", ctx));
        Assert.Contains(" data-lightbox aria-label=\"Enlarge image\"", Lightbox.Link("<img src=\"x\">", "https://media.test/harbour.jpg", "", ctx, always: true));
        // an unknown size is fine; the browser decides once the image has loaded
        Assert.Equal(
            "<a class=\"lw-lightbox-link\" href=\"/u.jpg\" data-lightbox=\"auto\" aria-label=\"Enlarge image: U\" data-lightbox-group=\"g\"><img></a>",
            Lightbox.Link("<img>", "/u.jpg", "U", ctx, group: "g"));
    }

    [Fact]
    public void Wraps_rich_text_images_not_already_in_a_link_with_their_largest_source()
    {
        var html =
            "<p>Intro</p><figure><img src=\"/a-640.jpg\" srcset=\"/a-640.jpg 640w, /a-1600.jpg 1600w\" alt=\"Market\"><figcaption>Saturday</figcaption></figure>" +
            "<a href=\"/elsewhere\"><img src=\"/b.jpg\" alt=\"Linked\"></a>" +
            "<img src=\"/c.jpg\" alt=\"\">" +
            "<img src=\"/d.jpg\" alt=\"Out\" data-no-lightbox>" +
            "<img src='/e.jpg' alt='Quote &quot;here&quot;' width='1200' height='800'>" +
            "<img src=\"/f.png\" alt=\"\" data-lightbox>" +
            "<img src=\"/g.png\" alt=\"Tiny\" width=\"64\" height=\"64\">" +
            "<img src=\"/h.jpg\" alt=\"Spacer\" role=\"presentation\">" +
            "<img src=\"/i.jpg\" alt=\"Hidden\" aria-hidden=\"true\">" +
            "<IMG SRC=\"/j.jpg\" ALT=\"Shouting\">";
        var output = Lightbox.WrapHtmlImages(html, "body");
        Assert.Contains("<a class=\"lw-lightbox-link\" href=\"/a-1600.jpg\" data-lightbox=\"auto\" aria-label=\"Enlarge image: Market\" data-lightbox-group=\"body\"><img src=\"/a-640.jpg\"", output);
        Assert.Contains("<a href=\"/elsewhere\"><img src=\"/b.jpg\" alt=\"Linked\"></a>", output);
        Assert.Contains("</a><img src=\"/c.jpg\" alt=\"\">", output);
        Assert.DoesNotContain("href=\"/d.jpg\"", output);
        Assert.Contains("href=\"/e.jpg\" data-lightbox=\"auto\" aria-label=\"Enlarge image: Quote &quot;here&quot;\" data-lightbox-width=\"1200\" data-lightbox-height=\"800\"", output);
        Assert.Contains("<a class=\"lw-lightbox-link\" href=\"/f.png\" data-lightbox aria-label=\"Enlarge image\" data-lightbox-group=\"body\"><img src=\"/f.png\"", output);
        Assert.DoesNotContain("href=\"/g.png\"", output);
        Assert.DoesNotContain("href=\"/h.jpg\"", output);
        Assert.DoesNotContain("href=\"/i.jpg\"", output);
        Assert.Contains("aria-label=\"Enlarge image: Shouting\" data-lightbox-group=\"body\"><IMG SRC=\"/j.jpg\"", output);
        Assert.Equal("<p>No images</p>", Lightbox.WrapHtmlImages("<p>No images</p>"));
        Assert.Equal("", Lightbox.WrapHtmlImages(null));
        Assert.Equal(Lightbox.WrapHtmlImages(html), Lightbox.WrapHtmlImages(Lightbox.WrapHtmlImages(html)));
        // a srcset image is not sized by its width attribute (that is the shown size, not the largest source's)
        Assert.DoesNotContain("data-lightbox-width=\"640\"", Lightbox.WrapHtmlImages("<img src=\"/s.jpg\" srcset=\"/l.jpg 2000w\" width=\"640\" height=\"480\" alt=\"S\">"));
        // a script URL is never linked
        Assert.Equal("<img src=\"javascript:x\" alt=\"X\">", Lightbox.WrapHtmlImages("<img src=\"javascript:x\" alt=\"X\">"));
        // a link that closes before the image: the image is wrapped again
        Assert.Contains("href=\"/k.jpg\"", Lightbox.WrapHtmlImages("<a href=\"/x\">x</a><img src=\"/k.jpg\" alt=\"K\">"));
    }

    // ---------------------------------------------------------------- renderers

    [Fact]
    public void Image_and_gallery_fields_open_in_the_lightbox_and_a_gallery_is_one_group()
    {
        var ctx = Ctx(("/big.jpg", 2400, 1600));
        var single = FieldRenderer.Value(new Cms.FieldDef("photo", "Photo", "media"), JsonValue.Create("/big.jpg"),
            new JsonObject { ["photo_alt"] = "A big photo" }, ctx);
        Assert.Equal(
            "<figure class=\"media\"><a class=\"lw-lightbox-link\" href=\"/big.jpg\" data-lightbox=\"auto\" aria-label=\"Enlarge image: A big photo\" data-lightbox-width=\"2400\" data-lightbox-height=\"1600\"><img src=\"/big.jpg\"",
            single[..single.IndexOf(" alt=", StringComparison.Ordinal)]);

        var gallery = FieldRenderer.Value(new Cms.FieldDef("photos", "Photos", "media", Multiple: true), new JsonArray("/1.jpg", "/2.jpg", "/3.jpg"), new JsonObject(), ctx);
        Assert.StartsWith("<div class=\"gallery-grid\" data-lightbox-group=\"\">", gallery);
        Assert.Equal(3, LightboxLink().Matches(gallery).Count);
        Assert.Contains("aria-label=\"Enlarge image: Photo 2 of 3\" data-lightbox-caption=\"Photo 2 of 3\"", gallery);
    }

    // ---------------------------------------------------------------- galleries

    [Fact]
    public void A_gallery_image_needs_no_alt_text_but_still_a_worthwhile_width()
    {
        Assert.True(Lightbox.Eligible("/a.jpg", "", (1600, 900), gallery: true));
        Assert.True(Lightbox.Eligible("/a.jpg", null, gallery: true));
        Assert.False(Lightbox.Eligible("/a.jpg", "", (120, 90), gallery: true));
        Assert.False(Lightbox.Eligible("javascript:x", "", gallery: true));
    }

    [Fact]
    public void A_gallery_caption_is_never_empty()
    {
        Assert.Equal("Harbour at dusk", Lightbox.GalleryCaption(" Harbour at dusk ", "Kyoto", 1, 5));
        Assert.Equal("Kyoto — photo 2 of 5", Lightbox.GalleryCaption("", "Kyoto", 1, 5));
        Assert.Equal("Photo 2 of 5", Lightbox.GalleryCaption(null, " ", 1, 5));
        Assert.Equal("Kyoto — photo", Lightbox.GalleryCaption(null, "Kyoto", 0, 1));
        Assert.Equal("Photo", Lightbox.GalleryCaption(null, null, 0, 1));
    }

    [Fact]
    public void A_gallery_link_always_opens_and_is_named_by_its_caption()
    {
        Assert.Equal(
            "<a class=\"lw-lightbox-link\" href=\"/g.jpg\" data-lightbox aria-label=\"Enlarge image: Kyoto — photo 2 of 3\" data-lightbox-width=\"2400\" data-lightbox-height=\"1600\" data-lightbox-caption=\"Kyoto — photo 2 of 3\"><img alt=\"\"></a>",
            Lightbox.GalleryLink("<img alt=\"\">", "/g.jpg", "", "Kyoto", 1, 3, Ctx(("/g.jpg", 2400, 1600))));
        Assert.Equal(
            "<a class=\"lw-lightbox-link\" href=\"/g.jpg\" data-lightbox aria-label=\"Enlarge image: Temple gate\" data-lightbox-caption=\"Temple gate\"><img></a>",
            Lightbox.GalleryLink("<img>", "/g.jpg", "Temple gate", "Kyoto", 0, 3, Ctx()));
        // tiny images stay plain
        Assert.Equal("<img>", Lightbox.GalleryLink("<img>", "/t.jpg", "", "Kyoto", 0, 3, Ctx(("/t.jpg", 100, 80))));
    }

    [Fact]
    public void Gallery_field_images_without_alt_text_enlarge_with_the_items_title_in_their_caption()
    {
        var ctx = Ctx(("/2.jpg", 2400, 1600));
        var html = FieldRenderer.Value(new Cms.FieldDef("gallery", "Gallery", "media", Multiple: true), new JsonArray("/1.jpg", "/2.jpg", "/3.jpg"),
            new JsonObject { ["name"] = "Kyoto" }, ctx);
        Assert.Equal(3, Regex.Matches(html, "<a class=\"lw-lightbox-link\" href=\"/\\d\\.jpg\" data-lightbox aria-label=").Count);
        Assert.Contains("aria-label=\"Enlarge image: Kyoto — photo 2 of 3\" data-lightbox-width=\"2400\" data-lightbox-height=\"1600\" data-lightbox-caption=\"Kyoto — photo 2 of 3\"><img src=\"/2.jpg\" alt=\"\"", html);

        // the page's own title when the fields have none
        var page = new RenderContext { Title = "Lofoten by road" };
        var untitled = FieldRenderer.Value(new Cms.FieldDef("gallery", "Gallery", "media", Multiple: true), new JsonArray("/1.jpg", "/2.jpg"), new JsonObject(), page);
        Assert.Contains("data-lightbox-caption=\"Lofoten by road — photo 1 of 2\"", untitled);
    }

    [Fact]
    public void Gallery_alt_text_comes_from_the_parallel_alt_list()
    {
        var html = FieldRenderer.Value(new Cms.FieldDef("photos", "Photos", "media", Multiple: true), new JsonArray("/1.jpg", "/2.jpg", "/3.jpg"),
            new JsonObject { ["title"] = "Kyoto", ["photos_alt"] = new JsonArray("Temple gate", "", "Moss garden") }, Ctx());
        Assert.Contains("aria-label=\"Enlarge image: Temple gate\" data-lightbox-caption=\"Temple gate\"><img src=\"/1.jpg\" alt=\"Temple gate\"", html);
        Assert.Contains("data-lightbox-caption=\"Kyoto — photo 2 of 3\"><img src=\"/2.jpg\" alt=\"\"", html);
        Assert.Contains("<img src=\"/3.jpg\" alt=\"Moss garden\"", html);

        // a single image takes the list's first entry
        var one = FieldRenderer.Value(new Cms.FieldDef("photo", "Photo", "media"), JsonValue.Create("/p.jpg"),
            new JsonObject { ["photo_alt"] = new JsonArray("The only photo") }, Ctx());
        Assert.Contains("<img src=\"/p.jpg\" alt=\"The only photo\"", one);
        Assert.Contains("aria-label=\"Enlarge image: The only photo\"", one);
    }

    [Fact]
    public void A_logo_grid_never_enlarges()
    {
        var html = FieldRenderer.Value(new Cms.FieldDef("client_logos", "Client logos", "media", Multiple: true), new JsonArray("/a.png", "/b.png"),
            new JsonObject { ["client_logos_alt"] = new JsonArray("Acme", "Globex") }, Ctx());
        Assert.StartsWith("<div class=\"gallery-grid logo-grid\">", html);
        Assert.DoesNotContain("data-lightbox", html);
        Assert.Contains("alt=\"Acme\"", html);
        Assert.Contains("alt=\"Globex\"", html);
    }

    [Fact]
    public void Gallery_sections_enlarge_every_image_with_alt_from_images_alt()
    {
        var ctx = new RenderContext { Title = "Volta One" };
        var html = SectionRenderer.Render(Section("gallery", new JsonObject
        {
            ["images"] = new JsonArray("/1.jpg", "/2.jpg", "/3.jpg"),
            ["images_alt"] = new JsonArray("Ember", "Graphite"),
            ["caption"] = "Four colours.",
        }), null, ctx);
        Assert.Contains("<div class=\"gallery-grid\" data-lightbox-group=\"\">", html);
        Assert.Equal(3, Regex.Matches(html, " data-lightbox aria-label=").Count);
        Assert.Contains("aria-label=\"Enlarge image: Ember\" data-lightbox-caption=\"Ember\"><img src=\"/1.jpg\" alt=\"Ember\"", html);
        Assert.Contains("data-lightbox-caption=\"Volta One — photo 3 of 3\"><img src=\"/3.jpg\" alt=\"\"", html);
        Assert.Contains("<figcaption>Four colours.</figcaption>", html);

        // the section heading names it when there is one
        var headed = SectionRenderer.Render(Section("gallery", new JsonObject { ["heading"] = "Market", ["images"] = new JsonArray("/1.jpg", "/2.jpg") }), null, ctx);
        Assert.Contains("data-lightbox-caption=\"Market — photo 2 of 2\"", headed);
    }

    [Fact]
    public void Alt_lists_are_never_shown_as_fields()
    {
        // declared in the schema
        var defs = new[]
        {
            new Cms.FieldDef("gallery", "Gallery", "media", Multiple: true),
            new Cms.FieldDef("gallery_alt", "Gallery alt text", "short_text", Multiple: true),
        };
        var fields = new JsonObject { ["gallery"] = new JsonArray("/1.jpg", "/2.jpg"), ["gallery_alt"] = new JsonArray("One", "Two") };
        var sb = new System.Text.StringBuilder();
        FieldRenderer.Fields(sb, fields, defs, Ctx());
        Assert.DoesNotContain("Gallery alt text", sb.ToString());
        Assert.DoesNotContain("<li>One</li>", sb.ToString());

        // inferred, without a schema
        var page = PageRenderer.Render(new JsonObject
        {
            ["title"] = "Kyoto",
            ["gallery"] = new JsonArray("https://m.test/1.jpg", "https://m.test/2.jpg"),
            ["gallery_alt"] = new JsonArray("One", "Two"),
            ["sections"] = new JsonArray(Section("photo_strip", new JsonObject
            {
                ["heading"] = "Strip",
                ["photos"] = new JsonArray("https://m.test/3.jpg", "https://m.test/4.jpg"),
                ["photos_alt"] = new JsonArray("Three", "Four"),
            })),
        }, null, "Kyoto", Ctx());
        Assert.DoesNotContain("Gallery alt", page);
        Assert.DoesNotContain("Photos alt", page);
        Assert.DoesNotContain("<li>One</li>", page);
        Assert.DoesNotContain("<li>Three</li>", page);
        Assert.Contains("alt=\"Two\"", page);
        Assert.Contains("alt=\"Four\"", page);
    }

    [Fact]
    public void Quote_portraits_and_feature_icons_use_their_alt_text_when_given()
    {
        var quote = SectionRenderer.Render(Section("quote", new JsonObject { ["quote"] = "Lovely", ["attribution"] = "Ada", ["image"] = "/ada.jpg", ["image_alt"] = "Ada smiling" }), null, Ctx());
        Assert.Contains("alt=\"Ada smiling\"", quote);
        var grid = SectionRenderer.Render(Section("feature_grid", new JsonObject { ["items"] = new JsonArray(new JsonObject { ["icon"] = "/i.svg", ["icon_alt"] = "Lightning bolt", ["title"] = "Fast" }) }), null, Ctx());
        Assert.Contains("alt=\"Lightning bolt\"", grid);
    }

    [Fact]
    public void Gallery_image_text_and_rich_text_sections_wrap_their_images()
    {
        var ctx = Ctx();
        var gallery = SectionRenderer.Render(Section("gallery", new JsonObject { ["heading"] = "Market", ["images"] = new JsonArray("/1.jpg", "/2.jpg") }), null, ctx);
        Assert.Contains("<div class=\"gallery-grid\" data-lightbox-group=\"\">", gallery);
        Assert.Equal(2, LightboxLink().Matches(gallery).Count);

        var split = SectionRenderer.Render(Section("image_text", new JsonObject { ["image"] = "/s.jpg", ["image_alt"] = "Shop", ["body"] = "<p><img src=\"/in.jpg\" alt=\"Inline\"></p>" }), null, ctx);
        Assert.Contains("<div class=\"split__media\"><a class=\"lw-lightbox-link\" href=\"/s.jpg\"", split);
        Assert.Contains("href=\"/in.jpg\"", split);

        var rich = SectionRenderer.Render(Section("rich_text", new JsonObject { ["body"] = "<p><img src=\"/r.jpg\" alt=\"Rich\"></p>" }), null, ctx);
        Assert.Contains("<div class=\"prose\"><p><a class=\"lw-lightbox-link\" href=\"/r.jpg\"", rich);

        var wysiwyg = FieldRenderer.Value(new Cms.FieldDef("body", "Body", "wysiwyg"), JsonValue.Create("<img src=\"/w.jpg\" alt=\"W\">"), null, ctx);
        Assert.Contains("href=\"/w.jpg\"", wysiwyg);
    }

    [Fact]
    public void Heroes_icons_quotes_and_linked_cards_are_not_wrapped_but_unlinked_cards_and_maps_are()
    {
        var ctx = Ctx();
        var page = PageRenderer.Render(new JsonObject
        {
            ["headline"] = "Welcome",
            ["hero_image"] = "/hero.jpg",
            ["hero_image_alt"] = "A hero",
            ["email"] = "hi@example.test",
            ["map_image"] = "/map.png",
            ["map_image_alt"] = "Map of the shop",
            ["sections"] = new JsonArray(
                Section("feature_grid", new JsonObject { ["items"] = new JsonArray(new JsonObject { ["icon"] = "/icon.svg", ["title"] = "Fast" }) }),
                Section("quote", new JsonObject { ["quote"] = "Lovely", ["attribution"] = "Ada", ["image"] = "/ada.jpg" })),
        }, null, "Welcome", ctx);
        Assert.DoesNotContain("href=\"/hero.jpg\"", page);
        Assert.DoesNotContain("href=\"/icon.svg\"", page);
        Assert.DoesNotContain("href=\"/ada.jpg\"", page);
        Assert.Contains("<a class=\"lw-lightbox-link\" href=\"/map.png\" data-lightbox=\"auto\" aria-label=\"Enlarge image: Map of the shop\"><img src=\"/map.png\"", page);

        var linked = FieldRenderer.Card(new JsonObject { ["title"] = "Linked", ["href"] = "/linked", ["image"] = "/card.jpg", ["image_alt"] = "Card" }, ctx);
        Assert.DoesNotContain("data-lightbox", linked);
        var unlinked = FieldRenderer.Card(new JsonObject { ["title"] = "Plain", ["image"] = "/card.jpg", ["image_alt"] = "Card" }, ctx);
        Assert.Contains("<a class=\"lw-lightbox-link\" href=\"/card.jpg\"", unlinked);
    }

    [Fact]
    public void A_collection_items_main_image_opens_in_the_lightbox_but_a_pages_hero_and_a_portrait_do_not()
    {
        var item = PageRenderer.Render(new JsonObject { ["name"] = "Kyoto", ["image"] = "/kyoto.jpg", ["image_alt"] = "Kyoto at dusk" }, null, "Kyoto", Ctx(), "item");
        Assert.Contains("<div class=\"hero__media\"><a class=\"lw-lightbox-link\" href=\"/kyoto.jpg\"", item);
        var page = PageRenderer.Render(new JsonObject { ["title"] = "About", ["image"] = "/about.jpg", ["image_alt"] = "Us" }, null, "About", Ctx());
        Assert.DoesNotContain("data-lightbox", page);
        var person = PageRenderer.Render(new JsonObject { ["name"] = "Ada", ["portrait"] = "/ada.jpg", ["portrait_alt"] = "Ada" }, null, "Ada", Ctx(), "item");
        Assert.DoesNotContain("data-lightbox", person);
    }

    [Fact]
    public void The_product_gallery_opens_every_image_as_one_group()
    {
        var p = JsonSerializer.Deserialize<Product>("""
        { "id": 2, "slug": "ethiopia-guji", "title": "Ethiopia Guji", "summary": null, "category": null,
          "images": [{ "url": "https://media.example/guji.jpg", "alt": "A bag of coffee" }, { "url": "https://media.example/guji-2.jpg", "alt": "" }],
          "price_range": { "min": 1800, "max": 1800, "currency": "USD" },
          "variants": [{ "sku": "G-1", "title": "340 g", "options": { "size": "340 g" }, "price": 1800, "compare_at_price": null, "currency": "USD", "in_stock": true, "stock": null, "image": null }] }
        """, CommerceJson.Options)!;
        var html = CommerceHtml.ProductPage(p, new ProductPageOptions("en", Demo: false, Sku: null));
        Assert.Contains(
            "<a class=\"lw-lightbox-link\" href=\"https://media.example/guji.jpg\" data-lightbox aria-label=\"Enlarge image: A bag of coffee\" data-lightbox-group=\"product-ethiopia-guji\"><img src=\"https://media.example/guji.jpg\" alt=\"A bag of coffee\"",
            html);
        Assert.Contains("<a hidden href=\"https://media.example/guji.jpg\" data-lightbox data-lightbox-group=\"product-ethiopia-guji\" data-lightbox-caption=\"A bag of coffee\"></a>", html);
        Assert.Contains("<a hidden href=\"https://media.example/guji-2.jpg\" data-lightbox data-lightbox-group=\"product-ethiopia-guji\" data-lightbox-caption=\"Ethiopia Guji\"></a>", html);
        // the thumbnails stay buttons that switch the main image
        Assert.Contains("data-lw-thumb=\"https://media.example/guji-2.jpg\"", html);
        Assert.Contains("data-lw-main-image", html);
    }

    [Fact]
    public void The_shop_script_moves_the_lightbox_link_with_the_main_image()
    {
        var js = File.ReadAllText(Path.Combine(WwwRoot(), "js", "commerce.js"));
        Assert.Contains("closest('a[data-lightbox]')", js);
    }

    // ---------------------------------------------------------------- sample sets

    public static TheoryData<string> Sets() => new(SampleSet.Names);

    [Theory]
    [MemberData(nameof(Sets))]
    public async Task Every_lightbox_link_in_the_sample_sets_wraps_one_described_image_and_no_other_link(string setName)
    {
        var set = SampleSet.Load(setName);
        var html = new System.Text.StringBuilder();
        foreach (var page in set.Pages)
            html.Append(PageRenderer.Render(await set.ExpandedFields(page), set.Schema.PageType(page.PageType), page.Title, set.Context()));
        foreach (var item in set.Items)
        {
            var col = set.Schema.Collection(item.Collection);
            html.Append(PageRenderer.Render((JsonObject)item.Fields.DeepClone(), col, ItemSummary.From(item.Fields, col).Title, set.Context(), "item"));
        }
        var all = html.ToString();
        var links = LightboxLinkWithBody().Matches(all);
        Assert.NotEmpty(links);
        foreach (Match m in links)
        {
            var body = m.Groups[2].Value;
            Assert.DoesNotContain("<a ", body);
            var img = Assert.Single(ImgTag().Matches(body));
            // described by its alt text, or (a gallery image) by its caption
            if (!Regex.IsMatch(img.Value, " alt=\"[^\"]*\\S[^\"]*\""))
            {
                Assert.Matches(" data-lightbox-caption=\"[^\"]*\\S[^\"]*\"", m.Groups[1].Value);
                Assert.Matches(" aria-label=\"Enlarge image: [^\"]*\\S[^\"]*\"", m.Groups[1].Value);
            }
            Assert.Matches(" href=\"[^\"#]+\"", m.Groups[1].Value);
        }
        // no hero of a page, no icon and no quote portrait is wrapped
        foreach (Match hero in PageHero().Matches(all)) Assert.DoesNotContain("data-lightbox", hero.Value);
        Assert.DoesNotMatch("<a class=\"lw-lightbox-link\"[^>]*><img [^>]*class=\"(feature__icon|quote__image|avatar)", all);
    }

    [Theory]
    [MemberData(nameof(Sets))]
    public async Task Every_gallery_image_in_the_sample_sets_enlarges_and_no_logo_does(string setName)
    {
        var set = SampleSet.Load(setName);
        var html = new System.Text.StringBuilder();
        foreach (var page in set.Pages)
            html.Append(PageRenderer.Render(await set.ExpandedFields(page), set.Schema.PageType(page.PageType), page.Title, set.Context()));
        foreach (var item in set.Items)
        {
            var col = set.Schema.Collection(item.Collection);
            html.Append(PageRenderer.Render((JsonObject)item.Fields.DeepClone(), col, ItemSummary.From(item.Fields, col).Title, set.Context(), "item"));
        }
        var all = html.ToString();
        if (setName is "wayfarer-journal" or "northlight-studio" or "harbor-table") Assert.NotEmpty(GalleryGrid().Matches(all));
        foreach (Match grid in GalleryGrid().Matches(all))
        {
            var images = ImgTag().Matches(grid.Value).Count;
            Assert.True(images > 0);
            Assert.Equal(images, Regex.Matches(grid.Value, "<a class=\"lw-lightbox-link\"[^>]* data-lightbox aria-label=\"Enlarge image: [^\"]+\"[^>]* data-lightbox-caption=\"[^\"]+\"").Count);
        }
        foreach (Match logos in LogoGrid().Matches(all)) Assert.DoesNotContain("data-lightbox", logos.Value);
        Assert.DoesNotContain("alt text</h", all);
        Assert.DoesNotContain("<dt>Gallery alt", all);
        Assert.DoesNotContain("<dt>Images alt", all);
    }

    // ---------------------------------------------------------------- browser script and CSP

    [Fact]
    public void The_browser_script_treats_gallery_images_as_enlargeable_without_alt_text()
    {
        var js = File.ReadAllText(Path.Combine(WwwRoot(), "js", "lightbox.js"));
        Assert.Contains("var GALLERY = '.gallery, .gallery-grid, [data-lightbox-group]';", js);
        Assert.Contains("function inGallery(el) { return !!el.closest(GALLERY) && !el.closest('.logo-grid'); }", js);
        Assert.Contains("gallery: inGallery(link)", js);
        Assert.Contains("if ((!i.alt.trim() && !i.gallery) || i.decorative) return false;", js);
        Assert.Contains("(!img.alt.trim() && !inGallery(img))", js);
        Assert.Contains("function galleryCaption(", js);
        Assert.Contains("if (!caption && inGallery(link))", js);
    }

    [Fact]
    public void The_browser_script_uses_the_shared_labels_and_no_eval()
    {
        var js = File.ReadAllText(Path.Combine(WwwRoot(), "js", "lightbox.js"));
        foreach (var label in new[] { "'Image viewer'", "'Close'", "'Previous image'", "'Next image'", "'Zoom in'", "'Zoom out'", "'Loading the full image'", "'Enlarge image'" })
            Assert.Contains(label, js);
        Assert.Contains("showModal", js);
        Assert.Contains("DOMContentLoaded", js);
        Assert.DoesNotContain("eval(", js);
        Assert.DoesNotContain("new Function", js);
        Assert.DoesNotContain("setAttribute('style'", js);
        Assert.DoesNotContain("<style", js);
        var css = File.ReadAllText(Path.Combine(WwwRoot(), "css", "site.css"));
        Assert.Contains(".lw-lightbox[open]", css);
        Assert.Contains("a[data-lightbox]:not([hidden])", css);
    }

    public const string StrictPolicy =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; " +
        "connect-src 'self'; frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";

    [Fact]
    public async Task The_layout_loads_the_lightbox_as_an_external_script_and_the_policy_is_unchanged()
    {
        Assert.Equal(StrictPolicy, ContentSecurityPolicy.For(LaunchTests.Options()));
        await using var site = new StubSite();
        var res = await site.Client().GetAsync("/privacy");
        var html = await res.Content.ReadAsStringAsync();
        Assert.Matches("<script src=\"/js/lightbox\\.js\\?v=[^\"]+\" defer></script>", html);
        Assert.Equal(StrictPolicy, res.Headers.GetValues("Content-Security-Policy").Single());
        var script = await site.Client().GetAsync("/js/lightbox.js");
        Assert.Equal(System.Net.HttpStatusCode.OK, script.StatusCode);
    }

    private static JsonObject Section(string type, JsonObject fields) => new() { ["type"] = type, ["fields"] = fields };

    private static string WwwRoot() => Path.Combine(SampleSet.RepoRoot(), "starters", "aspnetcore", "src", "Loomwork.Starter", "wwwroot");

    [GeneratedRegex("<a class=\"lw-lightbox-link\"")] private static partial Regex LightboxLink();
    [GeneratedRegex("(<a class=\"lw-lightbox-link\"[^>]*>)(.*?)</a>", RegexOptions.Singleline)] private static partial Regex LightboxLinkWithBody();
    [GeneratedRegex("<img [^>]*>", RegexOptions.IgnoreCase)] private static partial Regex ImgTag();
    [GeneratedRegex("<div class=\"gallery-grid\" data-lightbox-group=\"\">.*?</div>", RegexOptions.Singleline)] private static partial Regex GalleryGrid();
    [GeneratedRegex("<div class=\"gallery-grid logo-grid\">.*?</div>", RegexOptions.Singleline)] private static partial Regex LogoGrid();
    [GeneratedRegex("<article class=\"page page--(?!item)[^\"]*\"><header class=\"hero.*?</header>", RegexOptions.Singleline)] private static partial Regex PageHero();
}
