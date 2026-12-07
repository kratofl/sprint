namespace Sprint.Desktop.Features.Dashes;

public static class DashLayoutValidator
{
    public static bool IsValid(DashLayout layout)
    {
        if (string.IsNullOrWhiteSpace(layout.Id) || layout.GridCols <= 0 || layout.GridRows <= 0)
        {
            return false;
        }

        if (!DashTracks.AreValid(layout))
        {
            return false;
        }

        return Pages(layout).All(page => PageIsValid(page, layout.GridCols, layout.GridRows)) && DashVariants.AreValid(layout);
    }

    private static IEnumerable<DashPage> Pages(DashLayout layout)
    {
        if (layout.IdlePage is not null)
        {
            yield return layout.IdlePage;
        }

        foreach (DashPage page in layout.Pages)
        {
            yield return page;
        }
    }

    /// <summary>
    /// Every widget is a known type inside the grid, the groups form a tree, and no two widgets
    /// share a cell unless they sit in different layers of one stack (<see cref="DashWidgetGroups"/>).
    /// A stack's own cell is whole and inside the grid, holds the stack's widgets, and is shared
    /// by nothing outside the stack on those same terms.
    /// </summary>
    private static bool PageIsValid(DashPage page, int cols, int rows)
    {
        foreach (DashWidget widget in page.Widgets)
        {
            if (string.IsNullOrWhiteSpace(widget.Id) ||
                string.IsNullOrWhiteSpace(widget.Type) ||
                !DashWidgetCatalog.IsKnown(widget.Type) ||
                widget.Col < 0 ||
                widget.Row < 0 ||
                widget.ColSpan <= 0 ||
                widget.RowSpan <= 0 ||
                widget.Col + widget.ColSpan > cols ||
                widget.Row + widget.RowSpan > rows)
            {
                return false;
            }
        }

        if (!DashWidgetGroups.IsWellFormed(page) || !page.Groups.All(DashWidgetGroups.HasWholeCellOrNone))
        {
            return false;
        }

        foreach (DashWidgetGroup group in page.Groups)
        {
            if (DashWidgetGroups.Cell(group) is { } cell &&
                (cell.Col < 0 || cell.Row < 0 || cell.ColSpan <= 0 || cell.RowSpan <= 0 || cell.Col + cell.ColSpan > cols || cell.Row + cell.RowSpan > rows ||
                 DashWidgetGroups.BreaksStackCell(page, cell, group.Id, DashWidgetGroups.StackLayers(page, group))))
            {
                return false;
            }
        }

        List<Dictionary<string, string>> layers = page.Widgets.Select(widget => DashWidgetGroups.StackLayers(page, widget)).ToList();
        for (int first = 0; first < page.Widgets.Count; first++)
        {
            for (int second = first + 1; second < page.Widgets.Count; second++)
            {
                if (DashLayoutEditor.Intersects(page.Widgets[first], page.Widgets[second]) && !DashWidgetGroups.MayOverlap(layers[first], layers[second]))
                {
                    return false;
                }
            }

            DashWidget widget = page.Widgets[first];
            if (DashWidgetGroups.BreaksStackCell(page, new DashWidgetGroups.GridCell(widget.Col, widget.Row, widget.ColSpan, widget.RowSpan), widget.Id, layers[first]))
            {
                return false;
            }
        }

        return true;
    }
}
