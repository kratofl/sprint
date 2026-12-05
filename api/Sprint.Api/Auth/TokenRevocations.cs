using System.Data.Common;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Sprint.Api.Data;

namespace Sprint.Api.Auth;

/// <summary>
/// Signed-out tokens. A JWT stays valid until it expires, so signing out stores its <c>jti</c>
/// until then and the bearer middleware refuses it (<see cref="RejectRevokedAsync"/>) whenever it
/// authenticates a request: every GraphQL call, and the opening of a live ingest socket or a live
/// stream. A connection already open when the token is signed out stays open. Per token rather
/// than per user, so signing out on one device leaves the others signed in.
/// </summary>
public sealed class TokenRevocations(IDbContextFactory<SprintDbContext> dbFactory, TimeProvider time, ILogger<TokenRevocations> logger)
{
    /// <summary>
    /// Revokes the token <paramref name="user"/> was authenticated with. Safe to repeat and to run
    /// twice at once. False for a token from before tokens carried a <c>jti</c>: it cannot be told
    /// apart from the user's other tokens, and it lapses within a day. The token is stored even when
    /// <paramref name="ct"/> is cancelled (the caller may give up waiting and report the sign-out
    /// done anyway); only the cleanup after it stops.
    /// </summary>
    public async Task<bool> RevokeAsync(ClaimsPrincipal user, CancellationToken ct = default)
    {
        string? jti = user.FindFirstValue(JwtTokenService.TokenIdClaim);
        if (jti is null || !long.TryParse(user.FindFirstValue(JwtRegisteredClaimNames.Exp), out long exp))
            return false;

        await this.StoreAsync(jti, DateTimeOffset.FromUnixTimeSeconds(exp), CancellationToken.None);
        await this.PruneAsync(ct);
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

    private async Task StoreAsync(string jti, DateTimeOffset expiresAt, CancellationToken ct)
    {
        await using SprintDbContext db = await dbFactory.CreateDbContextAsync(ct);
        if (await db.RevokedTokens.AnyAsync(t => t.Jti == jti, ct))
            return;
        db.RevokedTokens.Add(new RevokedTokenEntity { Jti = jti, ExpiresAt = expiresAt });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // A sign-out of the same token raced this one and stored it first (a key violation).
            if (!await this.IsRevokedAsync(jti, ct))
                throw;
        }
    }

    /// <summary>
    /// Drops rows of tokens past their expiry (and the clock skew allowed on it), which their
    /// lifetime refuses anyway. Its own save, after the revocation is stored, so it cannot undo one.
    /// Best effort: a failure leaves the rows for the next sign-out rather than failing this one.
    /// </summary>
    private async Task PruneAsync(CancellationToken ct)
    {
        try
        {
            await using SprintDbContext db = await dbFactory.CreateDbContextAsync(ct);
            DateTimeOffset lapsed = time.GetUtcNow() - JwtTokenService.ClockSkew;
            db.RevokedTokens.RemoveRange(await db.RevokedTokens.Where(t => t.ExpiresAt < lapsed).ToListAsync(ct));
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            // Another sign-out pruned some of the same rows first; they are gone either way.
        }
        catch (Exception e) when (e is DbUpdateException or DbException or OperationCanceledException)
        {
            logger.LogWarning(e, "Could not drop lapsed signed-out tokens; the next sign-out tries again");
        }
    }
}
