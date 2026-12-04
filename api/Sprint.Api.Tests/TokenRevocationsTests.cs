using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;
using Sprint.Api.Auth;
using Sprint.Api.Data;
using Xunit;

namespace Sprint.Api.Tests;

/// <summary>Storing a signed-out token, when another sign-out runs at the same time.</summary>
public sealed class TokenRevocationsTests
{
    private readonly TestClock _clock = new();

    [Fact]
    public async Task Signing_out_the_same_token_twice_succeeds_both_times()
    {
        TokenRevocations revocations = this.Revocations(TestFactory.NewDb());
        ClaimsPrincipal token = this.Token("a");

        Assert.True(await revocations.RevokeAsync(token));
        Assert.True(await revocations.RevokeAsync(token));
        Assert.True(await revocations.IsRevokedAsync("a"));
    }

    [Fact]
    public async Task Two_sign_outs_of_one_token_at_once_both_succeed()
    {
        SaveRace race = new(EntityState.Added);
        TokenRevocations revocations = this.Revocations(TestFactory.NewDb(race));
        ClaimsPrincipal token = this.Token("a");

        // The other sign-out stores the token between this one's check and its save, which then
        // fails the way Postgres fails it.
        race.First = () => revocations.RevokeAsync(token);
        race.Failure = new DbUpdateException("23505: duplicate key value violates unique constraint \"RevokedTokens_pkey\"");

        Assert.True(await revocations.RevokeAsync(token));
        Assert.True(await revocations.IsRevokedAsync("a"));
    }

    [Fact]
    public async Task A_sign_out_whose_cleanup_races_another_still_revokes_its_token()
    {
        SaveRace race = new(EntityState.Deleted);
        IDbContextFactory<SprintDbContext> db = TestFactory.NewDb(race);
        TokenRevocations revocations = this.Revocations(db);
        await using (SprintDbContext seed = await db.CreateDbContextAsync())
        {
            seed.RevokedTokens.Add(new RevokedTokenEntity { Jti = "lapsed", ExpiresAt = this._clock.Now.AddDays(-1) });
            await seed.SaveChangesAsync();
        }

        // Both prune the lapsed row; the other one saves first.
        race.First = () => revocations.RevokeAsync(this.Token("b"));
        race.Failure = new DbUpdateConcurrencyException("The row was already deleted.");

        Assert.True(await revocations.RevokeAsync(this.Token("a")));
        Assert.True(await revocations.IsRevokedAsync("a"));
        Assert.True(await revocations.IsRevokedAsync("b"));
        Assert.False(await revocations.IsRevokedAsync("lapsed"));
    }

    [Fact]
    public async Task A_sign_out_whose_cleanup_fails_still_revokes_its_token()
    {
        SaveRace race = new(EntityState.Deleted);
        IDbContextFactory<SprintDbContext> db = TestFactory.NewDb(race);
        TokenRevocations revocations = this.Revocations(db);
        await using (SprintDbContext seed = await db.CreateDbContextAsync())
        {
            seed.RevokedTokens.Add(new RevokedTokenEntity { Jti = "lapsed", ExpiresAt = this._clock.Now.AddDays(-1) });
            await seed.SaveChangesAsync();
        }

        race.First = () => Task.CompletedTask;
        race.Failure = new DbUpdateException("40P01: deadlock detected");

        Assert.True(await revocations.RevokeAsync(this.Token("a")));
        Assert.True(await revocations.IsRevokedAsync("a"));
    }

    [Fact]
    public async Task A_sign_out_the_caller_gave_up_on_still_revokes_its_token()
    {
        TokenRevocations revocations = this.Revocations(TestFactory.NewDb());

        Assert.True(await revocations.RevokeAsync(this.Token("a"), new CancellationToken(canceled: true)));
        Assert.True(await revocations.IsRevokedAsync("a"));
    }

    private TokenRevocations Revocations(IDbContextFactory<SprintDbContext> db) => new(db, this._clock, NullLogger<TokenRevocations>.Instance);

    private ClaimsPrincipal Token(string jti) => new(new ClaimsIdentity(
    [
        new Claim(JwtTokenService.TokenIdClaim, jti),
        new Claim(JwtRegisteredClaimNames.Exp, this._clock.Now.AddHours(24).ToUnixTimeSeconds().ToString()),
    ], "test"));

    /// <summary>
    /// The first save with a revoked-token row in <paramref name="state"/> runs <see cref="First"/>
    /// to completion, then fails with <see cref="Failure"/>, as the database fails the save that
    /// lost a race.
    /// </summary>
    private sealed class SaveRace(EntityState state) : SaveChangesInterceptor
    {
        public Func<Task>? First { get; set; }
        public Exception? Failure { get; set; }

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (this.First is { } first && eventData.Context?.ChangeTracker.Entries<RevokedTokenEntity>().Any(e => e.State == state) == true)
            {
                this.First = null;
                await first();
                throw this.Failure ?? new InvalidOperationException("No failure to raise.");
            }

            return await base.SavingChangesAsync(eventData, result, cancellationToken);
        }
    }
}
