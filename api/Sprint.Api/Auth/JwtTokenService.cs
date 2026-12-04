using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using HotChocolate;
using Microsoft.IdentityModel.Tokens;

namespace Sprint.Api.Auth;

/// <summary>
/// Issues and validates HS256 JWTs: 24h TTL, claims <c>user_id</c> + <c>email</c>, and a
/// <c>jti</c> that signing out revokes (<see cref="TokenRevocations"/>). The same signing key
/// backs both this issuer and the JwtBearer validation middleware (<see cref="SprintAuthentication"/>).
/// </summary>
public sealed class JwtTokenService
{
    /// <summary>Custom claim types, matching the Go token so existing tokens stay compatible.</summary>
    public const string UserIdClaim = "user_id";
    public const string EmailClaim = "email";

    /// <summary>The token's own id, which signing out revokes.</summary>
    public const string TokenIdClaim = JwtRegisteredClaimNames.Jti;

    /// <summary>How long past its expiry a token is still accepted (clock drift between servers).</summary>
    public static readonly TimeSpan ClockSkew = TimeSpan.FromSeconds(30);

    private static readonly TimeSpan Ttl = TimeSpan.FromHours(24);

    private readonly SymmetricSecurityKey _key;

    public JwtTokenService(SymmetricSecurityKey key) => this._key = key;

    /// <summary>Creates and signs a token for the given user.</summary>
    public string Issue(string userId, string email)
    {
        DateTime now = DateTime.UtcNow;
        SigningCredentials creds = new SigningCredentials(this._key, SecurityAlgorithms.HmacSha256);
        JwtSecurityToken token = new JwtSecurityToken(
            claims:
            [
                new Claim(UserIdClaim, userId),
                new Claim(EmailClaim, email),
                new Claim(TokenIdClaim, Guid.NewGuid().ToString("N"))
            ],
            notBefore: now,
            expires: now.Add(Ttl),
            signingCredentials: creds);

        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    /// <summary>
    /// Validates a raw JWT's signature and lifetime and returns its <c>user_id</c> claim. Does
    /// not check revocation: requests are authenticated by the bearer middleware, which does
    /// (<see cref="TokenRevocations.RejectRevokedAsync"/>).
    /// </summary>
    public string ValidateAndGetUserId(string rawToken)
    {
        if (string.IsNullOrWhiteSpace(rawToken))
            throw new GraphQLException("Missing token.");
        try
        {
            ClaimsPrincipal principal = new JwtSecurityTokenHandler()
                .ValidateToken(rawToken, this.ValidationParameters, out _);
            return principal.FindFirst(UserIdClaim)?.Value
                   ?? throw new GraphQLException("Invalid token.");
        }
        catch (GraphQLException)
        {
            throw;
        }
        catch (Exception)
        {
            throw new GraphQLException("Invalid token.");
        }
    }

    /// <summary>Validation parameters shared with the JwtBearer middleware.</summary>
    public TokenValidationParameters ValidationParameters => new()
    {
        ValidateIssuer = false,
        ValidateAudience = false,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = this._key,
        ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
        ClockSkew = JwtTokenService.ClockSkew
    };

    /// <summary>Builds a signing key from the configured secret (dev fallback mirrors the Go default).</summary>
    public static SymmetricSecurityKey KeyFromSecret(string? secret)
    {
        string value = string.IsNullOrEmpty(secret)
            ? "changeme-set-JWT_SECRET-in-production"
            : secret;
        return new SymmetricSecurityKey(Encoding.UTF8.GetBytes(value));
    }
}
