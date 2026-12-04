using System.Threading.RateLimiting;
using HotChocolate;

namespace Sprint.Api.Auth;

/// <summary>
/// Rate limits on password sign-in and registration, against password guessing and account
/// spam. Applied in the two resolvers rather than per endpoint, because every mutation shares
/// <c>/graphql</c>. <c>login</c> is limited per client address (<see cref="ClientAddress"/>), tightly
/// per email from one address, and loosely per email from all addresses together (one account
/// guessed at from many), so a stranger's wrong guesses do not lock its owner out for long.
/// <c>register</c> is limited per client address. Every attempt counts, successful or not.
/// </summary>
public sealed class SignInThrottle : IDisposable
{
    /// <summary>The GraphQL error code of a throttled attempt.</summary>
    public const string ErrorCode = "RATE_LIMITED";

    public const int LoginsPerAddressPerMinute = 20;
    public const int LoginsPerEmailAndAddressPerMinute = 5;
    public const int LoginsPerEmailPerHour = 50;
    public const int RegistrationsPerAddressPerHour = 5;

    private readonly PartitionedRateLimiter<string> _loginsByAddress = Limiter<string>(LoginsPerAddressPerMinute, TimeSpan.FromMinutes(1));
    private readonly PartitionedRateLimiter<(string Email, string Address)> _loginsByEmailAndAddress = Limiter<(string, string)>(LoginsPerEmailAndAddressPerMinute, TimeSpan.FromMinutes(1));
    private readonly PartitionedRateLimiter<string> _loginsByEmail = Limiter<string>(LoginsPerEmailPerHour, TimeSpan.FromHours(1));
    private readonly PartitionedRateLimiter<string> _registrationsByAddress = Limiter<string>(RegistrationsPerAddressPerHour, TimeSpan.FromHours(1));

    /// <summary>
    /// Counts a login attempt; throws a <see cref="ErrorCode"/> error when it is one too many. An
    /// attempt refused by one limit does not count against those after it, so a guesser already
    /// throttled from one address does not use up the account's hourly allowance.
    /// </summary>
    public void Login(string clientAddress, string email)
    {
        const string message = "Too many sign-in attempts. Wait a minute and try again.";
        Take(this._loginsByAddress, clientAddress, message);
        Take(this._loginsByEmailAndAddress, (email, clientAddress), message);
        Take(this._loginsByEmail, email, "Too many sign-in attempts for this account. Try again later.");
    }

    /// <summary>Counts a registration attempt; throws a <see cref="ErrorCode"/> error when it is one too many.</summary>
    public void Register(string clientAddress) =>
        Take(this._registrationsByAddress, clientAddress, "Too many new accounts from this network. Try again later.");

    public void Dispose()
    {
        this._loginsByAddress.Dispose();
        this._loginsByEmailAndAddress.Dispose();
        this._loginsByEmail.Dispose();
        this._registrationsByAddress.Dispose();
    }

    private static void Take<TKey>(PartitionedRateLimiter<TKey> limiter, TKey key, string message)
    {
        using RateLimitLease lease = limiter.AttemptAcquire(key);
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
