import 'server-only'
import type { Operation } from '../gql/operations'
import { graphqlRequest, type ApiResult } from '../api/request.ts'

// Server-side base URL of the .NET API, read per request (the container sets it at
// run time). The browser never talks to it.
export const apiUrl = () => process.env.API_URL ?? 'http://localhost:8080'

// Whether every request reaches this server through Cloudflare Tunnel
// (SPRINT_BEHIND_TUNNEL=true), so its CF-Connecting-IP header is the browser's
// address as Cloudflare saw it. Otherwise anyone could set that header, and it
// is not passed on.
export const behindTunnel = () => process.env.SPRINT_BEHIND_TUNNEL === 'true'

// Calls the API from the server with the given session token (null when signed
// out), on behalf of the browser at `clientAddress` when known. Gives up after
// 10 s so a hung API shows as unavailable, not a hung page.
export function callApi<TData, TVariables>(
  operation: Operation<TData, TVariables>,
  variables: TVariables,
  token: string | null,
  clientAddress?: string,
): Promise<ApiResult<TData>> {
  return graphqlRequest(operation, variables, {
    url: apiUrl(),
    token,
    clientAddress,
    fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10_000) }),
  })
}
