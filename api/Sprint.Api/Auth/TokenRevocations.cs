using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Sprint.Api.Data;

namespace Sprint.Api.Auth;

/// <summary>
/// Signed-out tokens. A JWT stays valid until it expires, so signing out stores its <c>jti</c>
/// until then and the bearer middleware refuses it (<see cref="RejectRevokedAsync"/>) on every
/// request: GraphQL, the live ingest socket and the live stream alike. Per token rather than per
/// user, so signing out on one device leaves the others signed in.
/// </summary>
public sealed class TokenRevocations(IDbContextFactory<SprintDbContext> dbFactory, TimeProvider time)
{
    /// <summary>
    /// Revokes the token <paramref name="user"/> was authenticated with. False for a token from
    /// before tokens carried a <c>jti</c>: it cannot be told apart from the user's other tokens,
    /// and it lapses within a day.
    /// </summary>
    public async Task<bool> RevokeAsync(ClaimsPrincipal user, CancellationToken ct = default)
    {
        string? jti = user.FindFirstValue(JwtTokenService.TokenIdClaim);
        if (jti is null || !long.TryParse(user.FindFirstValue(JwtRegisteredClaimNames.Exp), out long exp))
            return false;

        await using SprintDbContext db = await dbFactory.CreateDbContextAsync(ct);
        // A token past its expiry (and the clock skew allowed on it) is refused for that alone.
        DateTimeOffset lapsed = time.GetUtcNow() - JwtTokenService.ClockSkew;
        db.RevokedTokens.RemoveRange(await db.RevokedTokens.Where(t => t.ExpiresAt < lapsed).ToListAsync(ct));
        if (await db.RevokedTokens.FindAsync([jti], ct) is null)
            db.RevokedTokens.Add(new RevokedTokenEntity { Jti = jti, ExpiresAt = DateTimeOffset.FromUnixTimeSeconds(exp) });
        await db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> IsRevokedAsync(string jti, CancellationToken ct = default)
    {
        await using SprintDbContext db = await dbFactory.CreateDbContextAsync(ct);
        return await db.RevokedTokens.AnyAsync(t => t.Jti == jti, ct);
    }

    /// <summary>JwtBearer's <c>OnTokenValidated</c>: fails a correctly signed, unexpired token that was signed out.</summary>
    public static async Task RejectRevokedAsync(TokenValidatedContext context)
    {
        if (context.Principal?.FindFirstValue(JwtTokenService.TokenIdClaim) is not { } jti)
            return;
        TokenRevocations revocations = context.HttpContext.RequestServices.GetRequiredService<TokenRevocations>();
        if (await revocations.IsRevokedAsync(jti, context.HttpContext.RequestAborted))
            context.Fail("This token was signed out.");
    }
}
