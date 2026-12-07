namespace Sprint.Desktop.Features.Dashes;

/// <summary>
/// The rules a page's widget groups add to the grid, mirrored from <c>groups.ts</c> in
/// <c>packages/dashboard</c> and <c>pageOverlaps</c> in the desktop app: whether the groups form a
/// tree, and which widgets may share cells. Widgets never overlap, except widgets in different
/// layers (direct children) of one one-at-a-time group, because the wheel draws only one of those
/// layers. A stack's own cell (<see cref="Cell"/>) holds its widgets and is taken like a widget's.
/// </summary>
public static class DashWidgetGroups
{
    /// <summary>A rectangle of grid cells.</summary>
    public readonly record struct GridCell(int Col, int Row, int ColSpan, int RowSpan)
    {
        public bool Intersects(GridCell other) =>
            this.Col < other.Col + other.ColSpan && this.Col + this.ColSpan > other.Col && this.Row < other.Row + other.RowSpan && this.Row + this.RowSpan > other.Row;

        public bool Contains(GridCell other) =>
            other.Col >= this.Col && other.Row >= this.Row && other.Col + other.ColSpan <= this.Col + this.ColSpan && other.Row + other.RowSpan <= this.Row + this.RowSpan;
    }

    /// <summary>
    /// A stack's own cell, or null: not a stack, or one from before stacks had a cell (its cell is
    /// then the bounds of its widgets).
    /// </summary>
    public static GridCell? Cell(DashWidgetGroup group) =>
        group.Mode == DashGroupMode.OneAtATime && group.Col is int col && group.Row is int row && group.ColSpan is int colSpan && group.RowSpan is int rowSpan
            ? new GridCell(col, row, colSpan, rowSpan)
            : null;

    /// <summary>Whether a group's cell fields are all set or none is.</summary>
    public static bool HasWholeCellOrNone(DashWidgetGroup group)
    {
        int set = (group.Col is null ? 0 : 1) + (group.Row is null ? 0 : 1) + (group.ColSpan is null ? 0 : 1) + (group.RowSpan is null ? 0 : 1);
        return set is 0 or 4;
    }

    /// <summary>
    /// Whether the page's groups form a tree: ids are unique across groups and widgets, every
    /// parent and every widget's group exists, and no group sits inside itself.
    /// </summary>
    public static bool IsWellFormed(DashPage page)
    {
        HashSet<string> ids = new(StringComparer.Ordinal);
        foreach (DashWidgetGroup group in page.Groups)
        {
            if (string.IsNullOrWhiteSpace(group.Id) || !ids.Add(group.Id))
            {
                return false;
            }
        }

        Dictionary<string, DashWidgetGroup> groups = page.Groups.ToDictionary(group => group.Id, StringComparer.Ordinal);
        foreach (DashWidget widget in page.Widgets)
        {
            if (groups.ContainsKey(widget.Id) || (widget.Group is not null && !groups.ContainsKey(widget.Group)))
            {
                return false;
            }
        }

        foreach (DashWidgetGroup group in page.Groups)
        {
            // A walk up longer than the number of groups has gone round a cycle.
            int steps = 0;
            for (string? at = group.Parent; at is not null; at = groups[at].Parent)
            {
                if (!groups.ContainsKey(at) || ++steps > groups.Count)
                {
                    return false;
                }
            }
        }

        return true;
    }

    /// <summary>
    /// For a widget on a well-formed page: each one-at-a-time group above it, mapped to the id of
    /// that group's child the widget descends from (its layer there).
    /// </summary>
    public static Dictionary<string, string> StackLayers(DashPage page, DashWidget widget) => LayersAbove(page, widget.Group, widget.Id);

    /// <summary>For a group on a well-formed page: each one-at-a-time group above it, mapped to its layer there, as for a widget.</summary>
    public static Dictionary<string, string> StackLayers(DashPage page, DashWidgetGroup group) => LayersAbove(page, group.Parent, group.Id);

    private static Dictionary<string, string> LayersAbove(DashPage page, string? parent, string selfId)
    {
        Dictionary<string, DashWidgetGroup> groups = page.Groups.ToDictionary(group => group.Id, StringComparer.Ordinal);
        Dictionary<string, string> layers = new(StringComparer.Ordinal);
        string below = selfId;
        for (string? at = parent; at is not null && groups.TryGetValue(at, out DashWidgetGroup? group); at = group.Parent)
        {
            if (group.Mode == DashGroupMode.OneAtATime)
            {
                layers.TryAdd(at, below);
            }

            below = at;
        }

        return layers;
    }

    /// <summary>
    /// A stack's layers the wheel can show, in draw order: the ids of its children that hold a
    /// widget and are not hidden. An empty child has nothing to show, so it is left out.
    /// </summary>
    public static List<string> ShownLayers(DashPage page, string stackId)
    {
        Dictionary<string, DashWidgetGroup> groups = page.Groups.ToDictionary(group => group.Id, StringComparer.Ordinal);
        List<string> layers = [];
        foreach (DashWidget widget in page.Widgets)
        {
            if (!StackLayers(page, widget).TryGetValue(stackId, out string? layer) || layers.Contains(layer))
            {
                continue;
            }

            bool hidden = layer == widget.Id ? widget.Hidden : groups.TryGetValue(layer, out DashWidgetGroup? group) && group.Hidden;
            if (!hidden)
            {
                layers.Add(layer);
            }
        }

        return layers;
    }

    /// <summary>
    /// Whether <paramref name="candidate"/>, the cells of widget or stack <paramref name="id"/> in
    /// the stack layers <paramref name="layers"/>, breaks a stack's own cell: it leaves the cell of a
    /// stack it sits in, or shares cells with a stack it is not in, unless the two are in different
    /// layers of one stack. What sits inside a candidate stack is checked on its own.
    /// </summary>
    public static bool BreaksStackCell(DashPage page, GridCell candidate, string id, IReadOnlyDictionary<string, string> layers)
    {
        foreach (DashWidgetGroup stack in page.Groups)
        {
            if (Cell(stack) is { } cell && BreaksCellOf(page, stack, cell, candidate, id, layers))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary><see cref="BreaksStackCell"/> for one stack and its <paramref name="cell"/>.</summary>
    public static bool BreaksCellOf(DashPage page, DashWidgetGroup stack, GridCell cell, GridCell candidate, string id, IReadOnlyDictionary<string, string> layers)
    {
        if (string.Equals(stack.Id, id, StringComparison.Ordinal))
        {
            return false;
        }

        if (layers.ContainsKey(stack.Id))
        {
            return !cell.Contains(candidate);
        }

        Dictionary<string, string> theirs = StackLayers(page, stack);
        return !theirs.ContainsKey(id) && cell.Intersects(candidate) && !MayOverlap(layers, theirs);
    }

    /// <summary>Whether two widgets may share cells: only when they sit in different layers of one stack.</summary>
    public static bool MayOverlap(IReadOnlyDictionary<string, string> first, IReadOnlyDictionary<string, string> second)
    {
        foreach (KeyValuePair<string, string> stack in first)
        {
            if (second.TryGetValue(stack.Key, out string? layer) && !string.Equals(layer, stack.Value, StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }
}
