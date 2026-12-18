using Loomwork.Starter.Cms;

namespace Loomwork.Starter.Tests;

public sealed class SafePathTests
{
    [Theory]
    [InlineData("/journal/x", "/journal/x")]
    [InlineData("/", "/")]
    [InlineData("/about?x=1", "/about?x=1")]
    [InlineData("/#top", "/#top")]
    [InlineData("//evil.example", "/")]
    [InlineData("https://evil.example", "/")]
    [InlineData("/\\evil.example", "/")]
    [InlineData("/%5Cevil.example", "/")]
    [InlineData("/%09/evil.example", "/")]
    [InlineData("/\tevil", "/")]
    [InlineData("/foo\nbar", "/")]
    [InlineData("journal", "/")]
    [InlineData(null, "/")]
    [InlineData("", "/")]
    public void Preview_and_consent_redirects_stay_on_site(string? path, string expected) =>
        Assert.Equal(expected, Endpoints.SafePath(path));

    [Theory]
    [InlineData("/journal/*", true)]
    [InlineData("/about", true)]
    [InlineData("https://evil.example", false)]
    [InlineData("//evil.example", false)]
    [InlineData("/\\evil", false)]
    [InlineData("/%5Cevil", false)]
    public void Cms_redirect_targets_must_be_local(string to, bool ok) =>
        Assert.Equal(ok, RedirectMiddleware.IsLocalTarget(to));
}
