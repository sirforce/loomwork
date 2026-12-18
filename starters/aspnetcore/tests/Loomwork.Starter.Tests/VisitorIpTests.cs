using Loomwork.Starter.Cms;
using Loomwork.Starter.Security;
using Microsoft.AspNetCore.Http;

namespace Loomwork.Starter.Tests;

public sealed class VisitorIpTests
{
    private static StarterOptions Opts(int hops = 1, bool trustCf = false) => new()
    {
        ApiUrl = "http://localhost",
        ReadToken = "cms_read_x",
        TrustedProxyHops = hops,
        TrustCfConnectingIp = trustCf,
    };

    [Fact]
    public void Prefers_the_connection_remote_address()
    {
        var ctx = new DefaultHttpContext();
        ctx.Connection.RemoteIpAddress = System.Net.IPAddress.Parse("203.0.113.9");
        ctx.Request.Headers["X-Forwarded-For"] = "198.51.100.1";
        ctx.Request.Headers["CF-Connecting-IP"] = "198.51.100.2";
        Assert.Equal("203.0.113.9", VisitorIp.For(ctx, Opts()));
    }

    [Fact]
    public void Ignores_cf_connecting_ip_by_default()
    {
        var ctx = new DefaultHttpContext();
        ctx.Request.Headers["CF-Connecting-IP"] = "198.51.100.2";
        ctx.Request.Headers["X-Forwarded-For"] = "198.51.100.4, 10.0.0.1";
        Assert.Equal("10.0.0.1", VisitorIp.For(ctx, Opts(hops: 1)));
        Assert.Equal("198.51.100.4", VisitorIp.For(ctx, Opts(hops: 2)));
    }

    [Fact]
    public void Uses_cf_connecting_ip_only_when_configured()
    {
        var ctx = new DefaultHttpContext();
        ctx.Request.Headers["CF-Connecting-IP"] = "198.51.100.2";
        ctx.Request.Headers["X-Forwarded-For"] = "198.51.100.4";
        Assert.Equal("198.51.100.2", VisitorIp.For(ctx, Opts(trustCf: true)));
    }

    [Fact]
    public void Forward_headers_send_visitor_ip_header()
    {
        var ctx = new DefaultHttpContext();
        ctx.Connection.RemoteIpAddress = System.Net.IPAddress.Parse("203.0.113.9");
        ctx.Request.Headers.UserAgent = "Mozilla/5.0";
        var h = VisitorIp.ForwardHeaders(ctx, Opts());
        Assert.Equal("203.0.113.9", h[VisitorIp.HeaderName]);
        Assert.Equal("203.0.113.9", h["X-Forwarded-For"]);
        Assert.Equal("Mozilla/5.0", h["User-Agent"]);
    }

    [Theory]
    [InlineData("198.51.100.4, 10.0.0.1", 1, "10.0.0.1")]
    [InlineData("198.51.100.4, 10.0.0.1", 2, "198.51.100.4")]
    [InlineData("198.51.100.4", 1, "198.51.100.4")]
    [InlineData("not-an-ip", 1, null)]
    [InlineData("", 1, null)]
    public void Rightmost_forwarded_entry(string header, int hops, string? expected) =>
        Assert.Equal(expected, VisitorIp.FromForwarded(header, hops));
}
