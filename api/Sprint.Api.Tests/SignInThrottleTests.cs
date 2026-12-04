using System.Net;
using System.Text.Json;
using HotChocolate;
using Microsoft.Extensions.Configuration;
using Sprint.Api.Auth;
using Xunit;

namespace Sprint.Api.Tests;

/// <summary>
/// The sign-in rate limits, over HTTP where the caller's address matters, so it takes the real
/// route: the <c>CF-Connecting-IP</c> a loopback caller (here, as the tunnel or the web would be) states.
/// </summary>
public sealed class SignInThrottleTests
{
    [Fact]
    public async Task One_login_too_many_for_an_email_from_one_address_is_throttled_but_its_owner_elsewhere_is_not()
    {
        await using ApiHost api = await ApiHost.StartAsync();
        for (int i = 0; i < SignInThrottle.LoginsPerEmailAndAddressPerMinute; i++)
            Assert.NotEqual(SignInThrottle.ErrorCode, ApiHost.ErrorCode(await LoginAsync(api, "ada@sprint.gg", "198.51.100.7")));

        Assert.Equal(SignInThrottle.ErrorCode, ApiHost.ErrorCode(await LoginAsync(api, "ADA@sprint.gg ", "198.51.100.7")));
        // A stranger guessing at the account does not lock its owner out.
        Assert.NotEqual(SignInThrottle.ErrorCode, ApiHost.ErrorCode(await LoginAsync(api, "ada@sprint.gg", "203.0.113.50")));
        Assert.NotEqual(SignInThrottle.ErrorCode, ApiHost.ErrorCode(await LoginAsync(api, "bob@sprint.gg", "198.51.100.7")));
    }

    [Fact]
    public async Task One_login_too_many_for_an_email_across_addresses_in_an_hour_is_throttled()
    {
        using SignInThrottle throttle = new(TimeProvider.System);
        // Spread over addresses, each within its own limits.
        await UseUpEmailLimitAsync(throttle, "ada@sprint.gg");

        GraphQLException throttled = await Assert.ThrowsAsync<GraphQLException>(() => throttle.LoginAsync("203.0.113.50", "ada@sprint.gg", Succeed));
        Assert.Equal(SignInThrottle.ErrorCode, throttled.Errors[0].Code);
        Assert.True(await throttle.LoginAsync("203.0.113.50", "bob@sprint.gg", Succeed));
    }

    [Fact]
    public async Task The_owner_still_signs_in_from_an_address_it_signed_in_from_before_while_others_guess()
    {
        using SignInThrottle throttle = new(TimeProvider.System);
        Assert.True(await throttle.LoginAsync("203.0.113.50", "ada@sprint.gg", Succeed));

        // That first sign-in, from an address not yet remembered, took one of the email's permits.
        await UseUpEmailLimitAsync(throttle, "ada@sprint.gg", SignInThrottle.LoginsPerEmailPerHour - 1);

        Assert.True(await throttle.LoginAsync("203.0.113.50", "ada@sprint.gg", Succeed));
        GraphQLException throttled = await Assert.ThrowsAsync<GraphQLException>(() => throttle.LoginAsync("203.0.113.51", "ada@sprint.gg", Succeed));
        Assert.Equal(SignInThrottle.ErrorCode, throttled.Errors[0].Code);
    }

    [Fact]
    public async Task Guesses_still_being_checked_count_so_a_burst_cannot_get_past_the_limit_per_email()
    {
        using SignInThrottle throttle = new(TimeProvider.System);
        TaskCompletionSource<bool> passwordCheck = new();
        // A burst from many addresses, every password check still running.
        List<Task<bool>> burst = [];
        for (int i = 0; i < SignInThrottle.LoginsPerEmailPerHour; i++)
            burst.Add(throttle.LoginAsync($"198.51.100.{i}", "ada@sprint.gg", () => passwordCheck.Task));

        GraphQLException throttled = await Assert.ThrowsAsync<GraphQLException>(() => throttle.LoginAsync("203.0.113.50", "ada@sprint.gg", Succeed));
        Assert.Equal(SignInThrottle.ErrorCode, throttled.Errors[0].Code);

        passwordCheck.SetResult(false);
        await Task.WhenAll(burst);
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
    // From loopback or a configured proxy (the tunnel, the web), the stated address is the client.
    [InlineData("10.203.0.10", "203.0.113.7", "203.0.113.7")]
    [InlineData("::ffff:10.203.0.10", "203.0.113.7", "203.0.113.7")]
    [InlineData("::1", "203.0.113.7", "203.0.113.7")]
    [InlineData("127.0.0.1", "203.0.113.7", "203.0.113.7")]
    // From any other peer a stated address could be anything, the peer is the client: a private
    // one too (Docker's port proxy makes outside callers look like the bridge gateway).
    [InlineData("10.203.0.1", "203.0.113.7", "10.203.0.1")]
    [InlineData("172.18.0.5", "203.0.113.7", "172.18.0.5")]
    [InlineData("198.51.100.1", "203.0.113.7", "198.51.100.1")]
    // Unparseable or absent: the peer.
    [InlineData("10.203.0.10", "not an address", "10.203.0.10")]
    [InlineData("::ffff:10.0.0.2", "", "10.0.0.2")]
    // An IPv6 client is keyed by its /64.
    [InlineData("10.203.0.10", "2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64")]
    [InlineData("2001:db8:1:2:bbbb::9", "", "2001:db8:1:2::/64")]
    public void The_client_address_is_the_stated_one_only_from_a_trusted_peer(string peer, string forwarded, string expected)
    {
        ClientAddress addresses = ClientAddress.FromConfig(Config(" 10.203.0.10 ,10.203.0.11"));

        Assert.Equal(expected, addresses.Of(IPAddress.Parse(peer), forwarded));
    }

    [Fact]
    public void A_trusted_proxy_that_is_not_an_address_stops_the_server_from_starting()
    {
        InvalidOperationException error = Assert.Throws<InvalidOperationException>(() => ClientAddress.FromConfig(Config("10.203.0.10,web")));
        Assert.Contains("'web'", error.Message);
    }

    /// <summary>Spends the email's hourly allowance on wrong guesses, one per address so no other limit is hit.</summary>
    private static async Task UseUpEmailLimitAsync(SignInThrottle throttle, string email, int permitsLeft = SignInThrottle.LoginsPerEmailPerHour)
    {
        for (int i = 0; i < permitsLeft; i++)
        {
            GraphQLException wrong = await Assert.ThrowsAsync<GraphQLException>(() => throttle.LoginAsync($"198.51.100.{i}", email, Fail));
            Assert.NotEqual(SignInThrottle.ErrorCode, wrong.Errors[0].Code);
        }
    }

    private static Task<bool> Succeed() => Task.FromResult(true);

    private static Task<bool> Fail() => throw new GraphQLException("Invalid credentials.");

    private static IConfiguration Config(string trustedProxies) =>
        new ConfigurationBuilder().AddInMemoryCollection([new(ClientAddress.TrustedProxiesSetting, trustedProxies)]).Build();

    private static Task<JsonElement> LoginAsync(ApiHost api, string email, string address) =>
        api.GraphQLAsync($$"""mutation { login(input: { email: "{{email}}", password: "wrong-password" }) { token } }""", clientAddress: address);

    private static Task<JsonElement> RegisterAsync(ApiHost api, string email, string address) =>
        api.GraphQLAsync($$"""mutation { register(input: { email: "{{email}}", password: "pw123456" }) { token } }""", clientAddress: address);
}
