using Loomwork.Starter.Cms;
using Loomwork.Starter.Security;
using Xunit;

namespace Loomwork.Starter.Tests;

/// <summary>LOOMWORK_API_INTERNAL_URL: server-to-server calls use the private address; the public one stays public.</summary>
public sealed class InternalApiUrlTests
{
    [Fact]
    public void Server_calls_use_the_internal_address_when_one_is_set()
    {
        var o = LaunchTests.Options(("LOOMWORK_API_INTERNAL_URL", "http://api.internal:3800/"));
        Assert.Equal("http://api.internal:3800", o.ApiUrl);
        Assert.Equal("https://api.example.test", o.PublicApiUrl);
    }

    [Fact]
    public void Without_it_both_are_the_public_address()
    {
        var o = LaunchTests.Options();
        Assert.Equal("https://api.example.test", o.ApiUrl);
        Assert.Equal("https://api.example.test", o.PublicApiUrl);
        var blank = LaunchTests.Options(("LOOMWORK_API_INTERNAL_URL", "  "));
        Assert.Equal("https://api.example.test", blank.ApiUrl);
    }

    [Fact]
    public void A_plain_http_internal_address_does_not_open_the_image_policy_to_http()
    {
        var o = LaunchTests.Options(("LOOMWORK_API_INTERNAL_URL", "http://api.internal:3800"));
        var csp = ContentSecurityPolicy.For(o);
        Assert.DoesNotContain("http:", csp.Split(';').First(d => d.TrimStart().StartsWith("img-src")).Split(' '));
    }
}
