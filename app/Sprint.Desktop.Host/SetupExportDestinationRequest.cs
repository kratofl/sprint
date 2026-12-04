namespace Sprint.Desktop.Host;

/// <summary>Body of <c>POST /api/setups/export-destination</c>: the full path the driver picked in the save dialog.</summary>
public sealed record SetupExportDestinationRequest(string? Path);
