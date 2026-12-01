namespace Sprint.Desktop.Features.Dashes;

/// <summary>
/// Brings a dash saved by an older Sprint up to date, wherever it comes from (the dash folder, the
/// legacy import, the cloud): old widget stacks become groups, retired widget types are rewritten,
/// zoned dashes move onto track sizes and every dash onto the one fixed grid, and every dash wears
/// the one flat look. Its variants get the same, or validating them would reject the whole dash.
/// Runs before <see cref="DashLayoutValidator"/>, which would otherwise reject the layout, and
/// reports whether anything changed so the caller can re-persist it.
/// </summary>
public static class DashMigrations
{
    public static bool Apply(DashLayout layout)
    {
        ArgumentNullException.ThrowIfNull(layout);
        bool changed = DashWidgetStackMigration.Apply(layout)
            | DashWidgetTypeMigration.Apply(layout)
            | DashTracks.MigrateZoned(layout)
            | DashTracks.MoveToFixedGrid(layout)
            | DashLooks.Flatten(layout);
        changed |= DashVariants.Update(layout, shown => DashWidgetStackMigration.Apply(shown)
            | DashWidgetTypeMigration.Apply(shown)
            | DashTracks.MoveToFixedGrid(shown)
            | DashLooks.Flatten(shown));
        return changed;
    }
}
