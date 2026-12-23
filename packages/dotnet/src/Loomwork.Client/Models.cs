using System.Text.Json;
using System.Text.Json.Serialization;

namespace Loomwork.Client;

/// <summary>JSON settings matching the API: snake_case names, case-insensitive reads.</summary>
public static class LoomworkJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };
}

public sealed record PageMeta(int Count, int? PreviousPage, int? NextPage);

public sealed record Paginated<T>(PageMeta Meta, IReadOnlyList<T> Data);

public sealed record OpenGraph
{
    public string? Title { get; init; }
    public string? Description { get; init; }
    public string? Url { get; init; }
    public string? Type { get; init; }
    public string? Image { get; init; }
    public string? ImageAlt { get; init; }
    public string? SiteName { get; init; }
    public string? Locale { get; init; }
}

public sealed record TwitterCard
{
    public string? Card { get; init; }
    public string? Site { get; init; }
    public string? Title { get; init; }
    public string? Description { get; init; }
    public string? Image { get; init; }
    public string? ImageAlt { get; init; }
}

public sealed record Alternate(string Hreflang, string Href);

/// <summary>A ready-to-render meta tag from the API: <c>name</c> or <c>property</c>, and its content.</summary>
public sealed record MetaTag
{
    public string? Name { get; init; }
    public string? Property { get; init; }
    public string Content { get; init; } = "";
}

/// <summary>A ready-to-render link tag from the API (canonical, hreflang alternates).</summary>
public sealed record LinkTag
{
    public string Rel { get; init; } = "";
    public string Href { get; init; } = "";
    public string? Hreflang { get; init; }
}

/// <summary>The resolved search, social and structured-data block of an item.</summary>
public sealed record SeoBlock
{
    public string Title { get; init; } = "";
    public string? Description { get; init; }
    public string? Canonical { get; init; }
    public string? Robots { get; init; }
    public OpenGraph? OpenGraph { get; init; }
    public TwitterCard? Twitter { get; init; }
    public IReadOnlyList<Alternate>? Alternates { get; init; }
    public IReadOnlyList<JsonElement>? JsonLd { get; init; }
    /// <summary>Every meta tag the API resolved, including article:*, product:price:* and image alt (spec 062).</summary>
    public IReadOnlyList<MetaTag>? MetaTags { get; init; }
    /// <summary>Canonical and hreflang link tags.</summary>
    public IReadOnlyList<LinkTag>? LinkTags { get; init; }
}

public sealed record Page<TFields>
{
    public string Slug { get; init; } = "";
    public string? PageType { get; init; }
    public string Status { get; init; } = "published";
    public DateTimeOffset? Published { get; init; }
    public DateTimeOffset? Updated { get; init; }
    public TFields Fields { get; init; } = default!;
    public SeoBlock? Seo { get; init; }
    public JsonElement? SeoFields { get; init; }
}

public sealed record AuthorSummary(string Slug, string FirstName, string LastName, string? ProfileImage);

public sealed record Term(string Name, string Slug);

public sealed record Author
{
    public string Slug { get; init; } = "";
    public string FirstName { get; init; } = "";
    public string LastName { get; init; } = "";
    public string? Bio { get; init; }
    public string? Title { get; init; }
    public string? ProfileImage { get; init; }
    public string? LinkedinUrl { get; init; }
    public string? TwitterHandle { get; init; }
    public string? InstagramHandle { get; init; }
    public string? FacebookUrl { get; init; }
    public string? PinterestUrl { get; init; }
}

public sealed record Post
{
    public string Slug { get; init; } = "";
    public string Title { get; init; } = "";
    public string Status { get; init; } = "published";
    public DateTimeOffset? Published { get; init; }
    public DateTimeOffset? Updated { get; init; }
    public string? Summary { get; init; }
    public string? Body { get; init; }
    public string? FeaturedImage { get; init; }
    public string? FeaturedImageAlt { get; init; }
    public string? Locale { get; init; }
    public AuthorSummary? Author { get; init; }
    public IReadOnlyList<Term> Categories { get; init; } = [];
    public IReadOnlyList<Term> Tags { get; init; } = [];
    public SeoBlock? Seo { get; init; }
}

public sealed record Redirect(string From, string To, int Status);

public record ReadOptions
{
    public string? Locale { get; init; }
    public bool? Preview { get; init; }
    public int? Levels { get; init; }
    /// <summary>Visitor claims for this request (members-only content). See <see cref="Loomwork.Client.VisitorClaims.Sign"/>.</summary>
    public string? VisitorClaims { get; init; }
}

public record ListOptions : ReadOptions
{
    public int? Page { get; init; }
    public int? PageSize { get; init; }
}

public sealed record PostListOptions : ListOptions
{
    public string? Author { get; init; }
    public string? Category { get; init; }
    public string? Tag { get; init; }
    public bool ExcludeBody { get; init; }
}

/// <summary>A page type and its schema (fields, components, SEO settings) as raw JSON.</summary>
public sealed record PageTypeSchema(string Id, string Slug, string Name, JsonElement Schema, int PageCount, DateTimeOffset CreatedAt)
{
    /// <summary>The number of its newest version: what to send as <c>base_version</c> when changing it.</summary>
    public int? Version { get; init; }
    public DateTimeOffset? UpdatedAt { get; init; }
}

/// <summary>A collection and its schema as raw JSON.</summary>
public sealed record CollectionSchema(string Id, string Key, string Name, JsonElement Schema, int ItemCount, DateTimeOffset CreatedAt)
{
    /// <summary>The number of its newest version: what to send as <c>base_version</c> when changing it.</summary>
    public int? Version { get; init; }
    public DateTimeOffset? UpdatedAt { get; init; }
}

/// <summary>A component of the library that page types share (a block such as a hero), with its fields as raw JSON.</summary>
public sealed record ComponentSchema(string Key, string? Name, string? Description, IReadOnlyList<JsonElement> Fields, int Version, IReadOnlyList<string> UsedBy, IReadOnlyList<string> DiffersIn);

public sealed record MediaItem(string Id, string Filename, string MimeType, long Size, string Url, int? Width, int? Height)
{
    /// <summary>Credit line, e.g. "Photo: Ada Example (CC0 1.0)" (spec 063).</summary>
    public string? Credit { get; init; }
    public string? Creator { get; init; }
    public string? CreatorUrl { get; init; }
    /// <summary>Licence name, e.g. "CC0 1.0".</summary>
    public string? License { get; init; }
    public string? LicenseUrl { get; init; }
    /// <summary>Where to get the file or a licence for it.</summary>
    public string? AcquireLicensePage { get; init; }
}

/// <summary>A form submission (spec 052). <see cref="Website"/> is a honeypot and must stay empty.</summary>
public sealed record FormSubmission
{
    public string? Name { get; init; }
    public required string Email { get; init; }
    public required string Message { get; init; }
    public IDictionary<string, string>? Fields { get; init; }
    public string? PageUrl { get; init; }
    public string? TurnstileToken { get; init; }
    public string? Website { get; init; }
}

/// <summary>The button of an ending: <see cref="Url"/> is an http(s) URL or a path that starts with one <c>/</c>.</summary>
public sealed record FormEndingButton(string Label, string Url);

/// <summary>
/// The ending the API answers to a submission, with the merge variables filled in. <see cref="BodyHtml"/> is rich
/// content (p, br, strong, b, em, i, u, a, ul, ol, li, h3, h4, blockquote) with values already HTML-escaped: show it
/// instead of <see cref="Message"/> when there is one, through your own HTML sanitizer like any rich text from the CMS.
/// </summary>
public sealed record FormEnding(string Id, string? Title, string? Message, string? RedirectUrl, string? BodyHtml = null, FormEndingButton? Button = null, FormEndingPage? Page = null);

/// <summary>
/// The page of the site a respondent goes to after sending (<see cref="FormEnding.Page"/>), where the ending is shown
/// once. <see cref="Path"/> starts with one <c>/</c>: follow it only when it does, and not when it starts with
/// <c>//</c> or <c>/\</c>. <see cref="Title"/> is empty for a members-only page.
/// </summary>
public sealed record FormEndingPage(string Path, string Title);

/// <summary>
/// An uploaded file (spec 081): what <c>Forms.UploadFileAsync</c> returns, and the answer of a file field in a
/// submission. <see cref="Type"/> is what the API found in the content, not what was declared.
/// </summary>
public sealed record FormUpload(string Id, string Name, long Size, string Type, string Url);

public sealed record FormReceipt(bool Received, FormEnding? Ending = null);

/// <summary>A submission to a builder form (spec 053): answers keyed by field key. <see cref="Website"/> is a honeypot.</summary>
public sealed record FormAnswersSubmission
{
    public required System.Text.Json.Nodes.JsonObject Answers { get; init; }
    public IDictionary<string, string>? Hidden { get; init; }
    public string? PageUrl { get; init; }
    public string? StartedToken { get; init; }
    public string? TurnstileToken { get; init; }
    public string? Website { get; init; }
    public string? ResumeToken { get; init; }
}

public sealed record PublicFormSettings(bool Turnstile, bool Closed, string? ClosedMessage = null, bool SaveAndContinue = false);

/// <summary>A published form as sites receive it (spec 053). <see cref="Definition"/> is the FormDefinition JSON.</summary>
public sealed record PublicForm(string Key, string Name, JsonElement Definition, PublicFormSettings Settings, string StartedToken);

public sealed record MediaListOptions
{
    public int? Page { get; init; }
    public int? PageSize { get; init; }
    /// <summary>image, video or document.</summary>
    public string? Type { get; init; }
    public string? Search { get; init; }
}


// --- Versioned documentation (spec 075) -------------------------------------------------------------

public sealed record DocVersionInfo(string Label, string Status, bool IsLatest, bool Indexable, DateTimeOffset? PublishedAt, DateTimeOffset CreatedAt);

public sealed record DocLocales(IReadOnlyList<string> Locales, string DefaultLocale);

public sealed record DocWorkspace(string Key, string Name, string UrlPattern, DocLocales? Locales, string? Latest, IReadOnlyList<DocVersionInfo> Versions);

public sealed record DocWorkspaceRef(string Key, string Name);

public sealed record DocTreeNode(string Slug, string Path, string Title, string? Summary, IReadOnlyList<DocTreeNode> Children);

public sealed record DocTree(DocWorkspaceRef Workspace, DocVersionInfo Version, string Locale, IReadOnlyList<DocTreeNode> Pages);

public sealed record DocPageLink(string Title, string Path);

/// <summary>The latest version, and this page's path there when it has one.</summary>
public sealed record DocLatest(string Label, string? Path);

public sealed record DocPage
{
    public required string Slug { get; init; }
    public required string Path { get; init; }
    public required string Title { get; init; }
    public required string Status { get; init; }
    public DateTimeOffset? Published { get; init; }
    public DateTimeOffset Updated { get; init; }
    public required string Locale { get; init; }
    /// <summary><c>title</c>, <c>body</c> (HTML) and <c>summary</c>.</summary>
    public JsonElement Fields { get; init; }
    public IReadOnlyList<DocPageLink?> Breadcrumbs { get; init; } = [];
    public DocPageLink? Previous { get; init; }
    public DocPageLink? Next { get; init; }
    public required DocWorkspaceRef Workspace { get; init; }
    public required DocVersionInfo Version { get; init; }
    public DocLatest? Latest { get; init; }
    public SeoBlock? Seo { get; init; }
}

// --- Commerce (spec 057). Money is always integer minor units. -----------------------------------

public sealed record ProductListOptions
{
    public string? Category { get; init; }
    public int? Page { get; init; }
    public int? PageSize { get; init; }
    public string? Locale { get; init; }
}

public sealed record PriceRange(long Min, long Max, string Currency);

public sealed record ProductImage(string Url, string Alt);

public sealed record ProductCategoryRef(string Slug, string Title);

public sealed record ProductVariant(
    string Sku,
    string Title,
    IReadOnlyDictionary<string, string> Options,
    long Price,
    long? CompareAtPrice,
    string Currency,
    bool InStock,
    int? Stock,
    string? Image);

public record Product(
    int Id,
    string Slug,
    string Title,
    string? Summary,
    IReadOnlyList<ProductImage> Images,
    ProductCategoryRef? Category,
    PriceRange? PriceRange,
    IReadOnlyList<ProductVariant> Variants);

public sealed record RelatedProduct(string Slug, string Title, IReadOnlyList<ProductImage> Images, PriceRange? PriceRange);

public sealed record ProductDetail(
    int Id,
    string Slug,
    string Title,
    string? Summary,
    IReadOnlyList<ProductImage> Images,
    ProductCategoryRef? Category,
    PriceRange? PriceRange,
    IReadOnlyList<ProductVariant> Variants,
    string? Description,
    IReadOnlyList<RelatedProduct> Related,
    JsonElement Seo) : Product(Id, Slug, Title, Summary, Images, Category, PriceRange, Variants);

public sealed record CartLine(string Sku, int Quantity);

/// <summary>Code is UNKNOWN_SKU, ARCHIVED, OUT_OF_STOCK, QUANTITY or MIXED_CURRENCY.</summary>
public sealed record QuoteProblem(string Sku, string Code, string Message, int? Available = null);

public sealed record QuoteLine(string Sku, int Quantity, long UnitPrice, long Total, string Title, string VariantTitle, string? Image, string ProductSlug);

public sealed record Quote(string? Currency, long Subtotal, IReadOnlyList<QuoteLine> Lines, IReadOnlyList<QuoteProblem> Problems, IReadOnlyList<string> Providers, bool TestMode);

/// <summary>A checkout request. Provider is stripe, paypal, shopify or amazon_pay; {ORDER_ID} and {TOKEN} in the URLs are replaced.</summary>
public sealed record CheckoutRequest
{
    public required string Provider { get; init; }
    public required IReadOnlyList<CartLine> Lines { get; init; }
    public required string SuccessUrl { get; init; }
    public required string CancelUrl { get; init; }
    public string? Email { get; init; }
    public string? Locale { get; init; }
}

public sealed record AmazonPayButton(string MerchantId, string PublicKeyId, string Payload, string Signature, bool Sandbox);

public sealed record CheckoutSession(
    string OrderId,
    string Token,
    string Provider,
    string? RedirectUrl,
    string? PaypalOrderId = null,
    string? ClientId = null,
    AmazonPayButton? AmazonPay = null);

/// <summary>Status is pending, paid, failed, canceled or refunded.</summary>
public sealed record OrderStatusResult(string Status, bool TestMode);
