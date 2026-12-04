using HotChocolate.AspNetCore;
using HotChocolate.Execution;
using Sprint.Api.Auth;

namespace Sprint.Api.GraphQL;

/// <summary>Hands resolvers the caller's address (<see cref="ClientAddress"/>) as global state, for the sign-in rate limits.</summary>
public sealed class ClientAddressInterceptor : DefaultHttpRequestInterceptor
{
    public override ValueTask OnCreateAsync(HttpContext context, IRequestExecutor requestExecutor, OperationRequestBuilder requestBuilder, CancellationToken cancellationToken)
    {
        requestBuilder.SetGlobalState(ClientAddress.StateKey, ClientAddress.Of(context));
        return base.OnCreateAsync(context, requestExecutor, requestBuilder, cancellationToken);
    }
}
