using System.Net;
using System.Net.Sockets;

namespace Sprint.Api.Auth;

/// <summary>
/// Who a request comes from, as a key for rate limits. Behind Cloudflare Tunnel every request
/// arrives from <c>cloudflared</c>, and sign-in from the web arrives from the web server, so the
/// client's own address travels in <c>CF-Connecting-IP</c>. That header is believed only from a
/// loopback or private-network peer (the tunnel, the web, a proxy on the host): a peer that
/// reaches the API from the internet could otherwise claim any address it likes.
/// </summary>
public static class ClientAddress
{
    /// <summary>The GraphQL global state key the address reaches resolvers under.</summary>
    public const string StateKey = "clientAddress";

    public const string ForwardedHeader = "CF-Connecting-IP";

    /// <summary>The key for a request whose peer address is not known.</summary>
    public const string Unknown = "unknown";

    public static string Of(HttpContext http) =>
        Of(http.Connection.RemoteIpAddress, http.Request.Headers[ForwardedHeader].ToString());

    /// <summary>
    /// The client's address as a key. An IPv6 client is keyed by its /64, the block one
    /// subscriber is normally given, so stepping through addresses in it does not dodge a limit.
    /// </summary>
    public static string Of(IPAddress? peer, string? forwarded)
    {
        if (peer is null)
            return Unknown;
        IPAddress client = Normalize(peer);
        if (IsPrivate(client) && IPAddress.TryParse(forwarded?.Trim(), out IPAddress? stated))
            client = Normalize(stated);
        if (client.AddressFamily != AddressFamily.InterNetworkV6)
            return client.ToString();

        byte[] bytes = client.GetAddressBytes();
        Array.Clear(bytes, 8, 8);
        return $"{new IPAddress(bytes)}/64";
    }

    private static IPAddress Normalize(IPAddress address) =>
        address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address;

    private static bool IsPrivate(IPAddress address)
    {
        if (IPAddress.IsLoopback(address) || address.IsIPv6UniqueLocal || address.IsIPv6LinkLocal)
            return true;
        if (address.AddressFamily != AddressFamily.InterNetwork)
            return false;
        byte[] b = address.GetAddressBytes();
        return b[0] == 10
            || (b[0] == 172 && b[1] >= 16 && b[1] <= 31)
            || (b[0] == 192 && b[1] == 168);
    }
}
