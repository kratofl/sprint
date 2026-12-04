using Microsoft.AspNetCore.Authentication.JwtBearer;

namespace Sprint.Api.Auth;

public static class SprintAuthentication
{
    /// <summary>
    /// Bearer-token authentication for every endpoint: tokens from <paramref name="jwt"/>, minus
    /// signed-out ones. Needs <see cref="TokenRevocations"/> registered. Shared by <c>Program</c>
    /// and the tests that run the HTTP pipeline.
    /// </summary>
    public static IServiceCollection AddSprintAuthentication(this IServiceCollection services, JwtTokenService jwt)
    {
        services
            .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(options =>
            {
                options.MapInboundClaims = false;
                options.TokenValidationParameters = jwt.ValidationParameters;
                options.Events = new JwtBearerEvents { OnTokenValidated = TokenRevocations.RejectRevokedAsync };
            });
        return services;
    }
}
