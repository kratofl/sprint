using System.ComponentModel.DataAnnotations;

namespace Sprint.Api.Data;

// Relational entities persisted in Postgres. These replace the Go in-memory maps
// (users) and implement the previously-stubbed session/setup/layout
// persistence. Free-form preset payloads are stored as opaque JSON text columns so
// preset richness round-trips losslessly.

public sealed class UserEntity
{
    [Key]
    public string Id { get; set; } = "";

    /// <summary>
    /// The password sign-in name. Null for an account created through Discord, which is asked for
    /// no email.
    /// </summary>
    public string? Email { get; set; }

    /// <summary>
    /// What other people see — an engineer, or a driver an engineer works with. Showing an email
    /// address instead is a disclosure nobody asked for, so the user has a name of their own.
    /// Empty until they set one; readers fall back to something neutral rather than the email.
    /// </summary>
    public string DisplayName { get; set; } = "";

    /// <summary>Empty for an account created through Discord that never set a password; it cannot sign in with one.</summary>
    public string PasswordHash { get; set; } = "";

    /// <summary>The linked Discord user id (a snowflake). Unique; null when not linked.</summary>
    public string? DiscordId { get; set; }

    /// <summary>The Discord avatar URL, refreshed on each Discord sign-in.</summary>
    public string? AvatarUrl { get; set; }

    /// <summary>May change the server settings. The first account on a server is the admin.</summary>
    public bool IsAdmin { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>The one row of server-wide settings, keyed <see cref="SingletonId"/>. Absent until an admin first saves.</summary>
public sealed class ServerSettingsEntity
{
    public const string SingletonId = "server";

    [Key]
    public string Id { get; set; } = SingletonId;
    public string InstanceName { get; set; } = "Sprint";
    public bool AllowRegistration { get; set; } = true;
    public DateTimeOffset UpdatedAt { get; set; }
}

public sealed class SessionEntity
{
    [Key]
    public string Id { get; set; } = "";
    public string OwnerId { get; set; } = "";

    /// <summary>
    /// The desktop's own session id, or <see cref="Id"/> for a session that never had one.
    /// Unique per owner and fixed once set: live telemetry (Influx tag <c>session_key</c>) and
    /// engineer exclusions are keyed by it, so changing it would orphan both.
    /// </summary>
    public string SessionKey { get; set; } = "";
    public string Game { get; set; } = "";
    public string Track { get; set; } = "";
    public string Car { get; set; } = "";
    public string SessionType { get; set; } = "unknown";
    public DateTimeOffset? StartedAt { get; set; }
    public string Data { get; set; } = "{}";
    public DateTimeOffset CreatedAt { get; set; }
}

public sealed class SetupEntity
{
    [Key]
    public string Id { get; set; } = "";
    public string OwnerId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Game { get; set; } = "";
    public string Car { get; set; } = "";
    public string Track { get; set; } = "";
    public string Data { get; set; } = "{}";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

public sealed class LayoutEntity
{
    [Key]
    public string Id { get; set; } = "";
    public string OwnerId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Data { get; set; } = "{}";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

/// <summary>A link a driver sends to make someone their race engineer. Single-use, 7 days, revocable.</summary>
public sealed class EngineerInviteEntity
{
    /// <summary>The unguessable token in the link.</summary>
    [Key]
    public string Token { get; set; } = "";
    public string DriverId { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }

    /// <summary>Set when somebody accepted it; a used link never works again.</summary>
    public DateTimeOffset? UsedAt { get; set; }
    public string? UsedById { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
}

/// <summary>An engineer of a driver. Keyed by the pair; the engineer sees all the driver's sessions minus exclusions.</summary>
public sealed class EngineerLinkEntity
{
    public string DriverId { get; set; } = "";
    public string EngineerId { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>
/// The driver hid one session from one engineer. Survives the engineer being removed and
/// invited again: a driver who hid a session once still expects it hidden.
/// </summary>
public sealed class SessionEngineerExclusionEntity
{
    public string DriverId { get; set; } = "";
    public string SessionKey { get; set; } = "";
    public string EngineerId { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>
/// A signed-out token, refused until <see cref="ExpiresAt"/> (its own expiry); after that its
/// lifetime refuses it anyway, so the row is pruned.
/// </summary>
public sealed class RevokedTokenEntity
{
    /// <summary>The token's <c>jti</c> claim.</summary>
    [Key]
    public string Jti { get; set; } = "";
    public DateTimeOffset ExpiresAt { get; set; }
}
