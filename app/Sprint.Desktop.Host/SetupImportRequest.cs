namespace Sprint.Desktop.Host;

/// <summary>Body of <c>POST /api/setups/import-review</c>: the setup files or zips the driver dropped or picked.</summary>
public sealed record SetupImportRequest(IReadOnlyList<string>? Paths);

/// <summary>Body of <c>POST /api/setups/recycle</c>: the setup to put in the recycle bin.</summary>
public sealed record SetupRecycleRequest(string? Id);
