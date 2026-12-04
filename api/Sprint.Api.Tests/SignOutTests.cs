using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Sprint.Api;
using Sprint.Api.Auth;
using Sprint.Api.Auth.Discord;
using Sprint.Api.Data;
using Sprint.Api.GraphQL;
using Sprint.Api.Live;
using Sprint.Api.Services;
using Sprint.Api.Telemetry;
using Sprint.Contracts;
using Xunit;

namespace Sprint.Api.Tests;

/// <summary>
/// Signing out over the real HTTP pipeline (Kestrel on a loopback port): the bearer middleware is
/// where a signed-out token has to be refused, for GraphQL and the live endpoints alike.
/// </summary>
public sealed class SignOutTests : IAsyncDisposable
{
    private static readonly JwtTokenService Tokens = new(JwtTokenService.KeyFromSecret("test-secret-long-enough-for-hs256-aaaaaa"));

    private readonly IDbContextFactory<SprintDbContext> _db = TestFactory.NewDb();
    private WebApplication? _app;
    private HttpClient? _http;

    [Fact]
    public async Task A_signed_out_token_is_refused_while_another_token_of_the_same_user_still_works()
    {
        HttpClient http = await this.StartAsync();
        (string signedOut, string other) = await this.TwoTokensOfOneUserAsync();

        JsonElement signOut = await GraphQLAsync(http, signedOut, "mutation { signOut }");
        Assert.True(signOut.GetProperty("data").GetProperty("signOut").GetBoolean());

        JsonElement refused = await GraphQLAsync(http, signedOut, "{ me { id } }");
        Assert.Equal("AUTH_NOT_AUTHENTICATED", refused.GetProperty("errors")[0].GetProperty("extensions").GetProperty("code").GetString());

        JsonElement accepted = await GraphQLAsync(http, other, "{ me { email } }");
        Assert.Equal("ada@sprint.gg", accepted.GetProperty("data").GetProperty("me").GetProperty("email").GetString());
    }

    [Fact]
    public async Task A_signed_out_token_cannot_open_a_live_stream()
    {
        HttpClient http = await this.StartAsync();
        (string signedOut, string other) = await this.TwoTokensOfOneUserAsync();
        await GraphQLAsync(http, signedOut, "mutation { signOut }");

        Assert.Equal(HttpStatusCode.Unauthorized, await StreamStatusAsync(http, signedOut));
        // Authenticated, so it gets as far as finding nothing live.
        Assert.Equal(HttpStatusCode.NotFound, await StreamStatusAsync(http, other));
    }

    public async ValueTask DisposeAsync()
    {
        this._http?.Dispose();
        if (this._app is not null)
            await this._app.DisposeAsync();
    }

    private async Task<(string SignedOut, string Other)> TwoTokensOfOneUserAsync()
    {
        UserService users = new(this._db, new PasswordHasher(), Tokens, new ServerSettingsService(this._db, DiscordOptions.Disabled));
        AuthRequest ada = new() { Email = "ada@sprint.gg", Password = "pw123456" };
        AuthResponse first = await users.RegisterAsync(ada);
        AuthResponse second = await users.LoginAsync(ada);
        return (first.Token, second.Token);
    }

    private static async Task<JsonElement> GraphQLAsync(HttpClient http, string token, string query)
    {
        using HttpRequestMessage request = new(HttpMethod.Post, "graphql") { Content = JsonContent.Create(new { query }) };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using HttpResponseMessage response = await http.SendAsync(request);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static async Task<HttpStatusCode> StreamStatusAsync(HttpClient http, string token)
    {
        using HttpRequestMessage request = new(HttpMethod.Get, "api/live/sessions/none/stream");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using HttpResponseMessage response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead);
        return response.StatusCode;
    }

    /// <summary>The API's auth, GraphQL and live endpoints as <c>Program</c> wires them, on an in-memory store.</summary>
    private async Task<HttpClient> StartAsync()
    {
        WebApplicationBuilder builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();

        IServiceCollection services = builder.Services;
        services.AddSingleton(new ServerInfo("test"));
        services.AddSingleton(Tokens);
        services.AddSingleton<PasswordHasher>();
        services.AddSingleton(this._db);
        services.AddSingleton<ITelemetryStore, NullTelemetryStore>();
        services.AddSingleton(new PublicUrls(null, null));
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton(DiscordOptions.Disabled);
        services.AddSingleton<IDiscordClient>(new FakeDiscord());
        services.AddSingleton<DiscordSignIn>();
        services.AddSingleton(new LiveHub(TimeProvider.System, LiveHub.DefaultReconnectGrace));
        services.AddSingleton<ServerSettingsService>();
        services.AddSingleton<UserService>();
        services.AddSingleton<CatalogService>();
        services.AddSingleton<EngineerService>();
        services.AddSingleton<TokenRevocations>();
        services.AddSprintAuthentication(Tokens);
        services.AddAuthorization();
        services
            .AddGraphQLServer()
            .AddAuthorization()
            .AddQueryType<Query>()
            .AddMutationType<Mutation>();

        this._app = builder.Build();
        this._app.UseAuthentication();
        this._app.UseAuthorization();
        this._app.MapGraphQL("/graphql");
        this._app.MapLiveEndpoints();
        await this._app.StartAsync();

        this._http = new HttpClient { BaseAddress = new Uri(this._app.Urls.First().TrimEnd('/') + "/") };
        return this._http;
    }
}
