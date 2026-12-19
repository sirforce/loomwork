using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Loomwork.Client;

namespace Loomwork.Client.Tests;

public class VisitorClaimsTests
{
    private const string Secret = "lwv_test-secret-0123456789abcdef0123456789abcdef";
    private const string Token = "cms_read_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    private const string Page = "{\"data\":{\"slug\":\"x\",\"page_type\":null,\"status\":\"published\",\"published\":null,\"updated\":\"2026-01-01T00:00:00.000Z\",\"fields\":{}},\"meta\":{\"count\":0,\"previous_page\":null,\"next_page\":null}}";

    private static byte[] Decode(string part) => Convert.FromBase64String(part.Replace('-', '+').Replace('_', '/').PadRight(part.Length + (4 - part.Length % 4) % 4, '='));

    [Fact]
    public void Signs_what_the_api_checks()
    {
        var now = DateTimeOffset.FromUnixTimeSeconds(1_800_000_000);
        var token = VisitorClaims.Sign(Secret, "env_1", "user-7", ["members", "gold", "members"], now: now);
        var parts = token.Split('.');
        Assert.Equal(3, parts.Length);
        Assert.DoesNotContain('=', token);
        Assert.DoesNotContain('+', token);
        Assert.DoesNotContain('/', token);
        Assert.Equal("{\"alg\":\"HS256\",\"typ\":\"JWT\"}", Encoding.UTF8.GetString(Decode(parts[0])));
        using var payload = JsonDocument.Parse(Decode(parts[1]));
        Assert.Equal("user-7", payload.RootElement.GetProperty("sub").GetString());
        Assert.Equal(["members", "gold"], payload.RootElement.GetProperty("access").EnumerateArray().Select(e => e.GetString()!).ToArray());
        Assert.Equal("env_1", payload.RootElement.GetProperty("aud").GetString());
        Assert.Equal(1_800_000_000, payload.RootElement.GetProperty("iat").GetInt64());
        Assert.Equal(1_800_000_900, payload.RootElement.GetProperty("exp").GetInt64());
        var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(Secret), Encoding.ASCII.GetBytes($"{parts[0]}.{parts[1]}"));
        Assert.Equal(expected, Decode(parts[2]));
    }

    [Fact]
    public void Refuses_what_cannot_be_a_token()
    {
        Assert.Throws<ArgumentException>(() => VisitorClaims.Sign("", "env_1", "u", []));
        Assert.Throws<ArgumentException>(() => VisitorClaims.Sign(Secret, "", "u", []));
        Assert.Throws<ArgumentException>(() => VisitorClaims.Sign(Secret, "env_1", "", []));
        Assert.Throws<ArgumentOutOfRangeException>(() => VisitorClaims.Sign(Secret, "env_1", "u", [], TimeSpan.FromMinutes(16)));
        Assert.Throws<ArgumentOutOfRangeException>(() => VisitorClaims.Sign(Secret, "env_1", "u", [], TimeSpan.Zero));
        Assert.NotEmpty(VisitorClaims.Sign(Secret, "env_1", "u", [], TimeSpan.FromSeconds(60)));
    }

    [Fact]
    public async Task A_client_for_one_visitor_sends_the_claims_as_a_header_never_in_the_address()
    {
        var handler = new StubHandler(_ => StubHandler.Json(Page));
        var cms = new LoomworkClient(new HttpClient(handler), new LoomworkOptions { BaseUrl = "https://cms.example/", Token = Token });
        var ann = cms.WithVisitor("ann.ann.ann");

        await ann.Pages.GetAsync<Dictionary<string, object>>("guide", "x");
        await cms.Pages.GetAsync<Dictionary<string, object>>("guide", "x");
        await ann.WithVisitor(null).Pages.GetAsync<Dictionary<string, object>>("guide", "x");
        await ann.WithVisitor("").Pages.GetAsync<Dictionary<string, object>>("guide", "x");
        await cms.Pages.GetAsync<Dictionary<string, object>>("guide", "x", new ReadOptions { VisitorClaims = "one.off.token" });
        await ann.Pages.GetAsync<Dictionary<string, object>>("guide", "x", new ReadOptions { VisitorClaims = "one.off.token" });
        await ann.Seo.LlmsAsync();

        Assert.Equal(["ann.ann.ann", null, null, null, "one.off.token", "one.off.token", "ann.ann.ann"], handler.Claims);
        Assert.All(handler.Requests, uri => Assert.DoesNotContain("ann", uri.ToString()));
        Assert.All(handler.Requests, uri => Assert.DoesNotContain("token", uri.Query));
        Assert.All(handler.Requests, uri => Assert.DoesNotContain("visitor", uri.ToString()));
        Assert.All(handler.Authorizations, a => Assert.Equal($"Bearer {Token}", a));
    }
}
