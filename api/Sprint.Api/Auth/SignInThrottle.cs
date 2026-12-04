using System.Threading.RateLimiting;
using HotChocolate;

namespace Sprint.Api.Auth;

/// <summary>
/// Rate limits on password sign-in and registration, against password guessing and account
/// spam. Applied in the two resolvers rather than per endpoint, because every mutation shares
/// <c>/graphql</c>. <c>login</c> is limited per client address (<see cref="ClientAddress"/>) and
/// tightly per email from one address, every attempt counting; and loosely per email from all
/// addresses together (one account guessed at from many), only wrong guesses counting. That last
/// limit is shared with strangers, so an address the account signed in from in the last
/// <see cref="RememberSignInsFor"/> skips it: its owner gets in while others guess. From a new
/// address the owner waits like anyone else. <c>register</c> is limited per client address.
/// </summary>
public sealed class SignInThrottle(TimeProvider time) : IDisposable
{
    /// <summary>The GraphQL error code of a throttled attempt.</summary>
    public const string ErrorCode = "RATE_LIMITED";

    public const int LoginsPerAddressPerMinute = 20;
    public const int LoginsPerEmailAndAddressPerMinute = 5;
    public const int FailedLoginsPerEmailPerHour = 50;
    public const int RegistrationsPerAddressPerHour = 5;

    /// <summary>How long a successful sign-in lets its email and address skip the per-email limit.</summary>
    public static readonly TimeSpan RememberSignInsFor = TimeSpan.FromDays(30);

    /// <summary>The most remembered sign-ins; past it the oldest is forgotten.</summary>
    public const int MaxRememberedSignIns = 10_000;

    private readonly PartitionedRateLimiter<string> _loginsByAddress = Limiter<string>(LoginsPerAddressPerMinute, TimeSpan.FromMinutes(1));
    private readonly PartitionedRateLimiter<(string Email, string Address)> _loginsByEmailAndAddress = Limiter<(string, string)>(LoginsPerEmailAndAddressPerMinute, TimeSpan.FromMinutes(1));
    private readonly PartitionedRateLimiter<string> _failedLoginsByEmail = Limiter<string>(FailedLoginsPerEmailPerHour, TimeSpan.FromHours(1));
    private readonly PartitionedRateLimiter<string> _registrationsByAddress = Limiter<string>(RegistrationsPerAddressPerHour, TimeSpan.FromHours(1));
    private readonly Dictionary<(string Email, string Address), DateTimeOffset> _signedIn = [];

    /// <summary>
    /// Runs <paramref name="signIn"/> unless the attempt is one too many, then throws a
    /// <see cref="ErrorCode"/> error instead. A <see cref="GraphQLException"/> from it (a wrong
    /// password) counts against the email; a success remembers the email and address.
    /// </summary>
    public async Task<T> LoginAsync<T>(string clientAddress, string email, Func<Task<T>> signIn)
    {
        const string message = "Too many sign-in attempts. Wait a minute and try again.";
        Take(this._loginsByAddress, clientAddress, message);
        Take(this._loginsByEmailAndAddress, (email, clientAddress), message);
        if (!this.SignedInRecently(email, clientAddress))
            Take(this._failedLoginsByEmail, email, "Too many sign-in attempts for this account. Try again later.", permits: 0);

        T result;
        try
        {
            result = await signIn();
        }
        catch (GraphQLException)
        {
            this._failedLoginsByEmail.AttemptAcquire(email).Dispose();
            throw;
        }

        this.Remember(email, clientAddress);
        return result;
    }

    /// <summary>Counts a registration attempt; throws a <see cref="ErrorCode"/> error when it is one too many.</summary>
    public void Register(string clientAddress) =>
        Take(this._registrationsByAddress, clientAddress, "Too many new accounts from this network. Try again later.");

    public void Dispose()
    {
        this._loginsByAddress.Dispose();
        this._loginsByEmailAndAddress.Dispose();
        this._failedLoginsByEmail.Dispose();
        this._registrationsByAddress.Dispose();
    }

    private bool SignedInRecently(string email, string clientAddress)
    {
        lock (this._signedIn)
            return this._signedIn.TryGetValue((email, clientAddress), out DateTimeOffset at) && time.GetUtcNow() - at < RememberSignInsFor;
    }

    private void Remember(string email, string clientAddress)
    {
        DateTimeOffset now = time.GetUtcNow();
        lock (this._signedIn)
        {
            if (this._signedIn.Count >= MaxRememberedSignIns && !this._signedIn.ContainsKey((email, clientAddress)))
            {
                foreach ((string Email, string Address) lapsed in this._signedIn.Where(s => now - s.Value >= RememberSignInsFor).Select(s => s.Key).ToList())
                    this._signedIn.Remove(lapsed);
                if (this._signedIn.Count >= MaxRememberedSignIns)
                    this._signedIn.Remove(this._signedIn.MinBy(s => s.Value).Key);
            }

            this._signedIn[(email, clientAddress)] = now;
        }
    }

    /// <summary>Takes <paramref name="permits"/> from <paramref name="key"/>'s limit; 0 only checks that one is left.</summary>
    private static void Take<TKey>(PartitionedRateLimiter<TKey> limiter, TKey key, string message, int permits = 1)
    {
        using RateLimitLease lease = limiter.AttemptAcquire(key, permits);
        if (!lease.IsAcquired)
            throw new GraphQLException(ErrorBuilder.New().SetMessage(message).SetCode(ErrorCode).Build());
    }

    private static PartitionedRateLimiter<TKey> Limiter<TKey>(int permits, TimeSpan window) where TKey : notnull =>
        PartitionedRateLimiter.Create<TKey, TKey>(key => RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permits,
            Window = window,
            QueueLimit = 0,
        }));
}
