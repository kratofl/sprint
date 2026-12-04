using System.Net;
using System.Text.Json;
using Sprint.Api.Auth;
using Xunit;

namespace Sprint.Api.Tests;

/// <summary>
/// The sign-in rate limits over HTTP, so the caller's address takes the real route: the
/// <c>CF-Connecting-IP</c> a loopback caller (here, as the tunnel or the web would be) states.
/// </summary>
public sealed class SignInThrottleTests
{
    [Fact]
    public async Task One_login_too_many_for_an_email_is_throttled_but_another_email_is_not()
    {
        await using ApiHost api = await ApiHost.StartAsync();
        for (int i = 0; i < SignInThrottle.LoginsPerEmailPerMinute; i++)
            Assert.NotEqual(SignInThrottle.ErrorCode, ApiHost.ErrorCode(await LoginAsync(api, "ada@sprint.gg", $"198.51.100.{i}")));

        // From yet another address: the limit is on the account being guessed at.
        Assert.Equal(SignInThrottle.ErrorCode, ApiHost.ErrorCode(await LoginAsync(api, "ADA@sprint.gg ", "198.51.100.99")));
        Assert.NotEqual(SignInThrottle.ErrorCode, ApiHost.ErrorCode(await LoginAsync(api, "bob@sprint.gg", "198.51.100.99")));
    }

    [Fact]
    public async Task One_login_too_many_from_an_address_is_throttled_but_another_address_is_not()
    {
        await using ApiHost api = await ApiHost.StartAsync();
        for (int i = 0; i < SignInThrottle.LoginsPerAddressPerMinute; i++)
            Assert.NotEqual(SignInThrottle.ErrorCode, ApiHost.ErrorCode(await LoginAsync(api, $"user{i}@sprint.gg", "203.0.113.7")));

        Assert.Equal(SignInThrottle.ErrorCode, ApiHost.ErrorCode(await LoginAsync(api, "fresh@sprint.gg", "203.0.113.7")));
        Assert.NotEqual(SignInThrottle.ErrorCode, ApiHost.ErrorCode(await LoginAsync(api, "fresh@sprint.gg", "203.0.113.8")));
    }

    [Fact]
    public async Task One_registration_too_many_from_an_address_is_throttled_but_another_address_is_not()
    {
        await using ApiHost api = await ApiHost.StartAsync();
        for (int i = 0; i < SignInThrottle.RegistrationsPerAddressPerHour; i++)
            Assert.Null(ApiHost.ErrorCode(await RegisterAsync(api, $"new{i}@sprint.gg", "203.0.113.7")));

        JsonElement throttled = await RegisterAsync(api, "late@sprint.gg", "203.0.113.7");
        Assert.Equal(SignInThrottle.ErrorCode, ApiHost.ErrorCode(throttled));
        Assert.Null(ApiHost.ErrorCode(await RegisterAsync(api, "late@sprint.gg", "203.0.113.8")));
    }

    [Theory]
    // From a private or loopback peer (the tunnel, the web), the stated address is the client.
    [InlineData("172.18.0.5", "203.0.113.7", "203.0.113.7")]
    [InlineData("::1", "203.0.113.7", "203.0.113.7")]
    // From a public peer, a stated address could be anything: the peer is the client.
    [InlineData("198.51.100.1", "203.0.113.7", "198.51.100.1")]
    // Unparseable or absent: the peer.
    [InlineData("10.0.0.2", "not an address", "10.0.0.2")]
    [InlineData("::ffff:10.0.0.2", "", "10.0.0.2")]
    // An IPv6 client is keyed by its /64.
    [InlineData("10.0.0.2", "2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64")]
    [InlineData("2001:db8:1:2:bbbb::9", "", "2001:db8:1:2::/64")]
    public void The_client_address_is_the_stated_one_only_from_a_private_peer(string peer, string forwarded, string expected)
    {
        Assert.Equal(expected, ClientAddress.Of(IPAddress.Parse(peer), forwarded));
    }

    private static Task<JsonElement> LoginAsync(ApiHost api, string email, string address) =>
        api.GraphQLAsync($$"""mutation { login(input: { email: "{{email}}", password: "wrong-password" }) { token } }""", clientAddress: address);

    private static Task<JsonElement> RegisterAsync(ApiHost api, string email, string address) =>
        api.GraphQLAsync($$"""mutation { register(input: { email: "{{email}}", password: "pw123456" }) { token } }""", clientAddress: address);
}
