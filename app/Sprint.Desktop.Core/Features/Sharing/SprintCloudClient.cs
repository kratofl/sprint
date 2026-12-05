using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Sprint.Contracts;

namespace Sprint.Desktop.Features.Sharing;

/// <summary>Why a cloud call did not produce an answer. Distinct, because the fixes differ.</summary>
public enum CloudFailure
{
    None,

    /// <summary>The server could not be reached at all.</summary>
    Unreachable,

    /// <summary>Not signed in, or the token is no longer accepted.</summary>
    NotSignedIn,

    /// <summary>The server said no, for a reason it stated.</summary>
    Rejected,
}

/// <summary>An answer, or the reason there is not one.</summary>
public sealed record CloudResult<T>(T? Value, CloudFailure Failure, string Message)
{
    public bool Ok => this.Failure == CloudFailure.None && this.Value is not null;

    public static CloudResult<T> Success(T value) => new(value, CloudFailure.None, "");

    public static CloudResult<T> Failed(CloudFailure failure, string message) =>
        new(default, failure, message);
}

/// <summary>
/// The desktop's client for Sprint cloud: sign-in, the profile and sync.
/// <para>
/// A hand-rolled GraphQL POST rather than a client library: there are a handful of operations, the
/// contracts are already shared through <c>Sprint.Contracts</c>, and a codegen pipeline for the
/// desktop would be a build dependency earning almost nothing.
/// </para>
/// </summary>
public sealed class SprintCloudClient
{
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    private readonly HttpClient _http;
    private readonly Func<string?> _token;

    public SprintCloudClient(HttpClient http, Func<string?> token)
    {
        this._http = http ?? throw new ArgumentNullException(nameof(http));
        this._token = token ?? throw new ArgumentNullException(nameof(token));
    }

    /// <summary>
    /// Every operation this client sends, by response field.
    /// <para>
    /// Exposed so a test can check them against the committed <c>web/schema.graphql</c>. A typo
    /// in a variable's type name is invisible to a stubbed transport and only shows up against
    /// a real server, which is the worst place to find it.
    /// </para>
    /// </summary>
    public static IReadOnlyDictionary<string, string> Operations { get; } =
        new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["register"] = "mutation($e:String!,$p:String!){register(input:{email:$e,password:$p}){token}}",
            ["login"] = "mutation($e:String!,$p:String!){login(input:{email:$e,password:$p}){token}}",
            ["redeemSignInTicket"] = "mutation($t:String!){redeemSignInTicket(ticket:$t){token}}",
            ["signOut"] = "mutation{signOut}",
            ["serverSettings"] = "{serverSettings{instanceName allowRegistration discordSignIn}}",
            ["me"] = "{me{id email displayName createdAt}}",
            ["setDisplayName"] = "mutation($n:String!){setDisplayName(displayName:$n){id email displayName createdAt}}",
            ["saveSession"] = "mutation($i:SaveSessionInput!){saveSession(input:$i){id}}",
            ["saveSetup"] = "mutation($i:SaveSetupInput!){saveSetup(input:$i){id}}",
            ["saveLayout"] = "mutation($i:SaveLayoutInput!){saveLayout(input:$i){id}}",
            ["sessions"] = "{sessions{id game track car sessionType startedAt data createdAt}}",
            ["setups"] = "{setups{id name data createdAt updatedAt}}",
            ["layouts"] = "{layouts{id name data createdAt updatedAt}}",
        };

    public Task<CloudResult<AuthResponse>> RegisterAsync(string email, string password, CancellationToken ct = default) =>
        this.CallAsync<AuthResponse>("register", new { e = email, p = password }, ct);

    public Task<CloudResult<AuthResponse>> SignInAsync(string email, string password, CancellationToken ct = default) =>
        this.CallAsync<AuthResponse>("login", new { e = email, p = password }, ct);

    /// <summary>Trades a browser sign-in's single-use ticket for a token.</summary>
    public Task<CloudResult<AuthResponse>> RedeemSignInTicketAsync(string ticket, CancellationToken ct = default) =>
        this.CallAsync<AuthResponse>("redeemSignInTicket", new { t = ticket }, ct);

    /// <summary>Revokes the token this client sends, so the server refuses it from now on.</summary>
    public Task<CloudResult<bool>> SignOutAsync(CancellationToken ct = default) =>
        this.CallAsync<bool>("signOut", null, ct);

    /// <summary>The server's public settings; needs no sign-in.</summary>
    public Task<CloudResult<ServerSettingsDto>> ServerSettingsAsync(CancellationToken ct = default) =>
        this.CallAsync<ServerSettingsDto>("serverSettings", null, ct);

    public Task<CloudResult<UserProfile>> MeAsync(CancellationToken ct = default) =>
        this.CallAsync<UserProfile>("me", null, ct);

    public Task<CloudResult<UserProfile>> SetDisplayNameAsync(string name, CancellationToken ct = default) =>
        this.CallAsync<UserProfile>("setDisplayName", new { n = name }, ct);

    public Task<CloudResult<SessionSummary>> SaveSessionAsync(SaveSessionInput input, CancellationToken ct = default) =>
        this.CallAsync<SessionSummary>("saveSession", new { i = input }, ct);

    public Task<CloudResult<SetupSummary>> SaveSetupAsync(SaveSetupInput input, CancellationToken ct = default) =>
        this.CallAsync<SetupSummary>("saveSetup", new { i = input }, ct);

    public Task<CloudResult<LayoutSummary>> SaveLayoutAsync(SaveLayoutInput input, CancellationToken ct = default) =>
        this.CallAsync<LayoutSummary>("saveLayout", new { i = input }, ct);

    public Task<CloudResult<List<SessionSummary>>> SessionsAsync(CancellationToken ct = default) =>
        this.CallAsync<List<SessionSummary>>("sessions", null, ct);

    public Task<CloudResult<List<SetupSummary>>> SetupsAsync(CancellationToken ct = default) =>
        this.CallAsync<List<SetupSummary>>("setups", null, ct);

    public Task<CloudResult<List<LayoutSummary>>> LayoutsAsync(CancellationToken ct = default) =>
        this.CallAsync<List<LayoutSummary>>("layouts", null, ct);

    private async Task<CloudResult<T>> CallAsync<T>(
        string field,
        object? variables,
        CancellationToken ct)
    {
        string query = Operations[field];
        using HttpRequestMessage request = new(HttpMethod.Post, "graphql")
        {
            Content = new StringContent(
                JsonSerializer.Serialize(new { query, variables }, Json),
                Encoding.UTF8,
                "application/json"),
        };

        if (this._token() is { Length: > 0 } token)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        string body;
        try
        {
            using HttpResponseMessage response = await this._http.SendAsync(request, ct).ConfigureAwait(false);
            body = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);

            if (response.StatusCode is System.Net.HttpStatusCode.Unauthorized
                or System.Net.HttpStatusCode.Forbidden)
            {
                return CloudResult<T>.Failed(CloudFailure.NotSignedIn, "Sign in to Sprint cloud first.");
            }
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or InvalidOperationException)
        {
            // Deliberately not the exception's own text: "No such host is known" is not
            // something to put in front of a driver.
            return CloudResult<T>.Failed(
                CloudFailure.Unreachable,
                "Could not reach Sprint cloud. Check your connection and the server address.");
        }

        GraphQLResponse<T>? parsed;
        try
        {
            parsed = JsonSerializer.Deserialize<GraphQLResponse<T>>(body, Json);
        }
        catch (JsonException)
        {
            return CloudResult<T>.Failed(CloudFailure.Rejected, "Sprint cloud returned something unreadable.");
        }

        if (parsed?.Errors is { Count: > 0 } errors)
        {
            return CloudResult<T>.Failed(Classify(errors[0].Message), errors[0].Message);
        }

        T? value = parsed?.Data is { } data && data.TryGetValue(field, out JsonElement element)
            ? element.Deserialize<T>(Json)
            : default;

        return value is null
            ? CloudResult<T>.Failed(CloudFailure.Rejected, "Sprint cloud returned no answer.")
            : CloudResult<T>.Success(value);
    }

    /// <summary>
    /// Maps the server's message onto an outcome a driver can act on. Matching on text is
    /// fragile in general; the alternative — an error-code enum across the GraphQL boundary — is
    /// more machinery than one special case justifies.
    /// </summary>
    private static CloudFailure Classify(string message) => message switch
    {
        _ when message.Contains("authoriz", StringComparison.OrdinalIgnoreCase)
            || message.Contains("authenticat", StringComparison.OrdinalIgnoreCase) => CloudFailure.NotSignedIn,
        _ => CloudFailure.Rejected,
    };

    private sealed record GraphQLResponse<T>(
        [property: JsonPropertyName("data")] Dictionary<string, JsonElement>? Data,
        [property: JsonPropertyName("errors")] List<GraphQLError>? Errors);

    private sealed record GraphQLError([property: JsonPropertyName("message")] string Message);
}
