using System.Net;
using System.Net.Sockets;

namespace Sprint.Api.Auth;

/// <summary>
/// Who a request comes from, as a key for rate limits. Behind Cloudflare Tunnel every request
/// arrives from <c>cloudflared</c>, and sign-in from the web arrives from the web server, so the
/// client's own address travels in <c>CF-Connecting-IP</c>. That header is believed only from a
/// loopback peer or one of the <see cref="TrustedProxiesSetting"/> addresses (the tunnel and web
/// containers): any other peer could claim any address it likes, and a private-network peer is no
/// exception, since Docker's port proxy makes outside callers look like one.
/// </summary>
public sealed class ClientAddress(IReadOnlySet<IPAddress> trustedProxies)
{
    /// <summary>Comma-separated addresses trusted to state the client's, besides loopback.</summary>
    public const string TrustedProxiesSetting = "SPRINT_TRUSTED_PROXIES";

    /// <summary>The GraphQL global state key the address reaches resolvers under.</summary>
    public const string StateKey = "clientAddress";

    public const string ForwardedHeader = "CF-Connecting-IP";

    /// <summary>The key for a request whose peer address is not known.</summary>
    public const string Unknown = "unknown";

    /// <summary>Reads <see cref="TrustedProxiesSetting"/>; throws on an entry that is not an IP address.</summary>
    public static ClientAddress FromConfig(IConfiguration config)
    {
        HashSet<IPAddress> trusted = [];
        foreach (string entry in (config[TrustedProxiesSetting] ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (!IPAddress.TryParse(entry, out IPAddress? address))
                throw new InvalidOperationException($"{TrustedProxiesSetting} holds '{entry}', which is not an IP address.");
            trusted.Add(Normalize(address));
        }
        return new ClientAddress(trusted);
    }

    public string Of(HttpContext http) =>
        this.Of(http.Connection.RemoteIpAddress, http.Request.Headers[ForwardedHeader].ToString());

    /// <summary>
    /// The client's address as a key. An IPv6 client is keyed by its /64, the block one
    /// subscriber is normally given, so stepping through addresses in it does not dodge a limit.
    /// </summary>
    public string Of(IPAddress? peer, string? forwarded)
    {
        if (peer is null)
            return Unknown;
        IPAddress client = Normalize(peer);
        if (this.IsTrusted(client) && IPAddress.TryParse(forwarded?.Trim(), out IPAddress? stated))
            client = Normalize(stated);
        if (client.AddressFamily != AddressFamily.InterNetworkV6)
            return client.ToString();

        byte[] bytes = client.GetAddressBytes();
        Array.Clear(bytes, 8, 8);
        return $"{new IPAddress(bytes)}/64";
    }

    private bool IsTrusted(IPAddress peer) => IPAddress.IsLoopback(peer) || trustedProxies.Contains(peer);

    private static IPAddress Normalize(IPAddress address) =>
        address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address;
}
