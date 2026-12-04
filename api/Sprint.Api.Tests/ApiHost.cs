using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Sprint.Api.Auth;
using Sprint.Api.Auth.Discord;
using Sprint.Api.Data;
using Sprint.Api.GraphQL;
using Sprint.Api.Live;
using Sprint.Api.Services;
using Sprint.Api.Telemetry;

namespace Sprint.Api.Tests;

/// <summary>
/// The API's auth, GraphQL and live endpoints wired as <c>Program</c> wires them, served by
/// Kestrel on a loopback port over an in-memory store. For what only the HTTP pipeline does:
/// bearer authentication and the caller's address.
/// </summary>
internal sealed class ApiHost : IAsyncDisposable
{
    public static readonly JwtTokenService Tokens = new(JwtTokenService.KeyFromSecret("test-secret-long-enough-for-hs256-aaaaaa"));

    private readonly WebApplication _app;

    private ApiHost(WebApplication app, IDbContextFactory<SprintDbContext> db, HttpClient http)
    {
        this._app = app;
        this.Db = db;
        this.Http = http;
    }

    public IDbContextFactory<SprintDbContext> Db { get; }

    public HttpClient Http { get; }

    public static async Task<ApiHost> StartAsync()
    {
        IDbContextFactory<SprintDbContext> db = TestFactory.NewDb();
        WebApplicationBuilder builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();

        IServiceCollection services = builder.Services;
        services.AddSingleton(new ServerInfo("test"));
        services.AddSingleton(Tokens);
        services.AddSingleton<PasswordHasher>();
        services.AddSingleton(db);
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
        services.AddSingleton<SignInThrottle>();
        // Loopback only, like an unconfigured server: this test client is loopback.
        services.AddSingleton(new ClientAddress(new HashSet<IPAddress>()));
        services.AddSprintAuthentication(Tokens);
        services.AddAuthorization();
        services
            .AddGraphQLServer()
            .AddAuthorization()
            .AddQueryType<Query>()
            .AddMutationType<Mutation>()
            .AddHttpRequestInterceptor<ClientAddressInterceptor>();

        WebApplication app = builder.Build();
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapGraphQL("/graphql");
        app.MapLiveEndpoints();
        await app.StartAsync();

        HttpClient http = new() { BaseAddress = new Uri(app.Urls.First().TrimEnd('/') + "/") };
        return new ApiHost(app, db, http);
    }

    /// <summary>
    /// Posts one GraphQL operation and returns the response body. <paramref name="clientAddress"/>
    /// goes in <c>CF-Connecting-IP</c>, which the API believes from this loopback caller.
    /// </summary>
    public async Task<JsonElement> GraphQLAsync(string query, string? token = null, string? clientAddress = null)
    {
        using HttpRequestMessage request = new(HttpMethod.Post, "graphql") { Content = JsonContent.Create(new { query }) };
        if (token is not null)
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (clientAddress is not null)
            request.Headers.Add(ClientAddress.ForwardedHeader, clientAddress);
        using HttpResponseMessage response = await this.Http.SendAsync(request);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    /// <summary>The <c>extensions.code</c> of a response's first error, or null when it has none.</summary>
    public static string? ErrorCode(JsonElement response) =>
        response.TryGetProperty("errors", out JsonElement errors)
        && errors[0].TryGetProperty("extensions", out JsonElement extensions)
        && extensions.TryGetProperty("code", out JsonElement code)
            ? code.GetString()
            : null;

    public async ValueTask DisposeAsync()
    {
        this.Http.Dispose();
        await this._app.DisposeAsync();
    }
}
