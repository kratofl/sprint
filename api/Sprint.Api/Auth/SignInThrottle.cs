using System.Threading.RateLimiting;
using HotChocolate;

namespace Sprint.Api.Auth;

/// <summary>
/// Rate limits on password sign-in and registration, against password guessing and account
/// spam. Applied in the two resolvers rather than per endpoint, because every mutation shares
/// <c>/graphql</c>. <c>login</c> is limited per client address (<see cref="ClientAddress"/>) and
/// per email (one account guessed at from many addresses), <c>register</c> per client address.
/// Every attempt counts, successful or not.
/// </summary>
public sealed class SignInThrottle : IDisposable
{
    /// <summary>The GraphQL error code of a throttled attempt.</summary>
    public const string ErrorCode = "RATE_LIMITED";

    public const int LoginsPerEmailPerMinute = 5;
    public const int LoginsPerAddressPerMinute = 20;
    public const int RegistrationsPerAddressPerHour = 5;

    private readonly PartitionedRateLimiter<string> _loginsByEmail = Limiter(LoginsPerEmailPerMinute, TimeSpan.FromMinutes(1));
    private readonly PartitionedRateLimiter<string> _loginsByAddress = Limiter(LoginsPerAddressPerMinute, TimeSpan.FromMinutes(1));
    private readonly PartitionedRateLimiter<string> _registrationsByAddress = Limiter(RegistrationsPerAddressPerHour, TimeSpan.FromHours(1));

    /// <summary>Counts a login attempt; throws a <see cref="ErrorCode"/> error when it is one too many.</summary>
    public void Login(string clientAddress, string email)
    {
        const string message = "Too many sign-in attempts. Wait a minute and try again.";
        Take(this._loginsByAddress, clientAddress, message);
        Take(this._loginsByEmail, email, message);
    }

    /// <summary>Counts a registration attempt; throws a <see cref="ErrorCode"/> error when it is one too many.</summary>
    public void Register(string clientAddress) =>
        Take(this._registrationsByAddress, clientAddress, "Too many new accounts from this network. Try again later.");

    public void Dispose()
    {
        this._loginsByEmail.Dispose();
        this._loginsByAddress.Dispose();
        this._registrationsByAddress.Dispose();
    }

    private static void Take(PartitionedRateLimiter<string> limiter, string key, string message)
    {
        using RateLimitLease lease = limiter.AttemptAcquire(key);
        if (!lease.IsAcquired)
            throw new GraphQLException(ErrorBuilder.New().SetMessage(message).SetCode(ErrorCode).Build());
    }

    private static PartitionedRateLimiter<string> Limiter(int permits, TimeSpan window) =>
        PartitionedRateLimiter.Create<string, string>(key => RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permits,
            Window = window,
            QueueLimit = 0,
        }));
}
