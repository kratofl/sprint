using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Sprint.Api.Auth;
using Sprint.Api.Auth.Discord;
using Sprint.Api.Services;
using Sprint.Contracts;
using Xunit;

namespace Sprint.Api.Tests;

/// <summary>
/// Signing out over the real HTTP pipeline: the bearer middleware is where a signed-out token has
/// to be refused, for GraphQL and the live endpoints alike.
/// </summary>
public sealed class SignOutTests
{
    [Fact]
    public async Task A_signed_out_token_is_refused_while_another_token_of_the_same_user_still_works()
    {
        await using ApiHost api = await ApiHost.StartAsync();
        (string signedOut, string other) = await TwoTokensOfOneUserAsync(api);

        JsonElement signOut = await api.GraphQLAsync("mutation { signOut }", signedOut);
        Assert.True(signOut.GetProperty("data").GetProperty("signOut").GetBoolean());

        JsonElement refused = await api.GraphQLAsync("{ me { id } }", signedOut);
        Assert.Equal("AUTH_NOT_AUTHENTICATED", ApiHost.ErrorCode(refused));

        JsonElement accepted = await api.GraphQLAsync("{ me { email } }", other);
        Assert.Equal("ada@sprint.gg", accepted.GetProperty("data").GetProperty("me").GetProperty("email").GetString());
    }

    [Fact]
    public async Task A_signed_out_token_cannot_open_a_live_stream()
    {
        await using ApiHost api = await ApiHost.StartAsync();
        (string signedOut, string other) = await TwoTokensOfOneUserAsync(api);
        await api.GraphQLAsync("mutation { signOut }", signedOut);

        Assert.Equal(HttpStatusCode.Unauthorized, await StreamStatusAsync(api, signedOut));
        // Authenticated, so it gets as far as finding nothing live.
        Assert.Equal(HttpStatusCode.NotFound, await StreamStatusAsync(api, other));
    }

    private static async Task<(string SignedOut, string Other)> TwoTokensOfOneUserAsync(ApiHost api)
    {
        UserService users = new(api.Db, new PasswordHasher(), ApiHost.Tokens, new ServerSettingsService(api.Db, DiscordOptions.Disabled));
        AuthRequest ada = new() { Email = "ada@sprint.gg", Password = "pw123456" };
        AuthResponse first = await users.RegisterAsync(ada);
        AuthResponse second = await users.LoginAsync(ada);
        return (first.Token, second.Token);
    }

    private static async Task<HttpStatusCode> StreamStatusAsync(ApiHost api, string token)
    {
        using HttpRequestMessage request = new(HttpMethod.Get, "api/live/sessions/none/stream");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using HttpResponseMessage response = await api.Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead);
        return response.StatusCode;
    }
}
