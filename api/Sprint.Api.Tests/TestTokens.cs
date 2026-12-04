using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.IdentityModel.Tokens;
using Sprint.Api.Auth;

namespace Sprint.Api.Tests;

internal static class TestTokens
{
    /// <summary>
    /// The <c>user_id</c> of a token <paramref name="tokens"/> signed and that has not expired;
    /// throws <see cref="SecurityTokenException"/> for any other. Signature and lifetime only, not
    /// revocation: the API itself authenticates through the bearer middleware.
    /// </summary>
    public static string UserIdOf(this JwtTokenService tokens, string rawToken)
    {
        ClaimsPrincipal principal;
        try
        {
            principal = new JwtSecurityTokenHandler().ValidateToken(rawToken, tokens.ValidationParameters, out _);
        }
        catch (ArgumentException ex)
        {
            // A malformed token.
            throw new SecurityTokenException("Invalid token.", ex);
        }
        return principal.FindFirstValue(JwtTokenService.UserIdClaim) ?? throw new SecurityTokenException("The token has no user_id.");
    }
}
