using System.Text.Json;
using System.Text.Json.Serialization;

namespace Sprint.Desktop.Features.Dashes;

/// <summary>
/// A dash's grid: <see cref="DashLayout.ColSizes"/> and <see cref="DashLayout.RowSizes"/> are its
/// column widths and row heights as shares (only their ratios count), so one dash fits every
/// screen and a screen profile never refits it. The renderer places widgets on them
/// (<c>track_rect</c> in <c>renderer/src/grid.rs</c>). Every dash is on the one fixed grid
/// (<see cref="FixedCols"/> by <see cref="FixedRows"/>); a dash saved on other tracks moves onto
/// it (<see cref="MoveToFixedGrid"/>).
/// </summary>
public static class DashTracks
{
    public const int Cols = 12;
    public const int Rows = 9;

    /// <summary>The most tracks a side may have; far more than a wheel screen holds.</summary>
    public const int MaxTracks = 48;

    // The columns at 800 px: a bar column each side, a 4-column grid either side of a centre of
    // two (the gear's), as the zoned dashes were drawn. The rows at 480 px: a short top row (the
    // RPM bar), eight even below.
    private static readonly double[] FixedColSizes = [40, 68, 68, 68, 68, 88, 88, 68, 68, 68, 68, 40];
    private static readonly double[] FixedRowSizes = [36, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5];

    /// <summary>The fixed grid's columns, as a new list for a dash to own.</summary>
    public static List<double> FixedCols() => [.. FixedColSizes];

    /// <summary>The fixed grid's rows, as a new list for a dash to own.</summary>
    public static List<double> FixedRows() => [.. FixedRowSizes];

    /// <summary>A new dash's gear: the centre's two columns, top three rows.</summary>
    public static DashWidget DefaultGear() => new() { Id = "gear", Type = "gear", Col = 5, Row = 1, ColSpan = 2, RowSpan = 3 };

    /// <summary>Whether a layout is on the fixed grid.</summary>
    public static bool IsFixed(DashLayout layout)
    {
        ArgumentNullException.ThrowIfNull(layout);
        return layout.GridCols == FixedColSizes.Length && layout.GridRows == FixedRowSizes.Length
            && layout.ColSizes is { } cols && cols.SequenceEqual(FixedColSizes)
            && layout.RowSizes is { } rows && rows.SequenceEqual(FixedRowSizes);
    }

    /// <summary>
    /// Moves a dash onto the fixed grid: each widget's edges go to the nearest fixed line (a zoned
    /// dash's widgets keep every pixel, its wide centre column becoming the centre's two), and one
    /// that would end up with no width or height keeps one track. Every page, the idle page and
    /// the pit limiter's widgets move. A dash the snap would make two widgets overlap that did not
    /// is left as it is, and so is an older even-grid dash (no track sizes), which still refits to
    /// its screen. Reports whether it moved.
    /// </summary>
    public static bool MoveToFixedGrid(DashLayout layout)
    {
        ArgumentNullException.ThrowIfNull(layout);
        if (layout.ColSizes is not { } cols || layout.RowSizes is not { } rows || !AreValid(layout) || IsFixed(layout))
        {
            return false;
        }

        int[] colLines = SnapLines([.. cols], FixedColSizes);
        int[] rowLines = SnapLines([.. rows], FixedRowSizes);
        List<List<DashWidget>> lists = [.. Pages(layout).Select(page => page.Widgets)];
        PitLimiterWidgets? pitLimiter = ReadPitLimiter(layout);
        if (pitLimiter?.Widgets is { } pitWidgets)
        {
            lists.Add(pitWidgets);
        }

        List<(DashWidget Widget, GridBox Box)> moves = [];
        foreach (List<DashWidget> widgets in lists)
        {
            GridBox[] boxes = [.. widgets.Select(widget => new GridBox(
                Span(colLines, widget.Col, widget.ColSpan, FixedColSizes.Length),
                Span(rowLines, widget.Row, widget.RowSpan, FixedRowSizes.Length)))];
            for (int first = 0; first < widgets.Count; first++)
            {
                for (int second = first + 1; second < widgets.Count; second++)
                {
                    if (boxes[first].Overlaps(boxes[second]) && !DashLayoutEditor.Intersects(widgets[first], widgets[second]))
                    {
                        return false;
                    }
                }
            }

            moves.AddRange(widgets.Zip(boxes));
        }

        foreach ((DashWidget widget, GridBox box) in moves)
        {
            (widget.Col, widget.ColSpan) = box.Cols;
            (widget.Row, widget.RowSpan) = box.Rows;
        }

        if (pitLimiter is not null && layout.ExtensionData is { } extension)
        {
            extension["pitLimiter"] = JsonSerializer.SerializeToElement(pitLimiter);
        }

        layout.GridCols = FixedColSizes.Length;
        layout.GridRows = FixedRowSizes.Length;
        layout.ColSizes = FixedCols();
        layout.RowSizes = FixedRows();
        return true;
    }

    /// <summary>A widget's place on the fixed grid: its first column and how many, its first row and how many.</summary>
    private readonly record struct GridBox((int Start, int Length) Cols, (int Start, int Length) Rows)
    {
        public bool Overlaps(GridBox other) =>
            Crosses(this.Cols, other.Cols) && Crosses(this.Rows, other.Rows);

        private static bool Crosses((int Start, int Length) a, (int Start, int Length) b) =>
            a.Start < b.Start + b.Length && b.Start < a.Start + a.Length;
    }

    /// <summary>For each line of <paramref name="from"/> (0 to its track count), the nearest line of <paramref name="to"/>, both as shares of the side.</summary>
    private static int[] SnapLines(double[] from, double[] to)
    {
        double[] target = Lines(to);
        return [.. Lines(from).Select(at => Enumerable.Range(0, target.Length).MinBy(line => Math.Abs(target[line] - at)))];
    }

    /// <summary>A side's lines as shares of it, from 0 to 1.</summary>
    private static double[] Lines(double[] sizes)
    {
        double total = sizes.Sum();
        double[] lines = new double[sizes.Length + 1];
        for (int track = 0; track < sizes.Length; track++)
        {
            lines[track + 1] = lines[track] + (sizes[track] / total);
        }

        return lines;
    }

    /// <summary>A span's snapped start and length: never empty and never past the grid's <paramref name="tracks"/>.</summary>
    private static (int Start, int Length) Span(int[] lines, int start, int length, int tracks)
    {
        int last = lines.Length - 1;
        int from = lines[Math.Clamp(start, 0, last)];
        int to = lines[Math.Clamp(start + length, 0, last)];
        if (to <= from)
        {
            (from, to) = from >= tracks ? (tracks - 1, tracks) : (from, from + 1);
        }

        return (from, to - from);
    }

    private static IEnumerable<DashPage> Pages(DashLayout layout) =>
        layout.IdlePage is null ? layout.Pages : layout.Pages.Prepend(layout.IdlePage);

    /// <summary>
    /// The pit limiter (<c>pitLimiter</c>) is the renderer's and the designer's; Core keeps it as
    /// raw JSON and reads only its widgets here. One that does not parse is left as it is.
    /// </summary>
    private static PitLimiterWidgets? ReadPitLimiter(DashLayout layout)
    {
        if (layout.ExtensionData?.TryGetValue("pitLimiter", out JsonElement raw) != true || raw.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        try
        {
            return raw.Deserialize<PitLimiterWidgets>();
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private sealed class PitLimiterWidgets
    {
        [JsonPropertyName("widgets")]
        public List<DashWidget>? Widgets { get; set; }

        [JsonExtensionData]
        public Dictionary<string, JsonElement>? ExtensionData { get; set; }
    }

    /// <summary>Whether a layout's track sizes, when it has them, fit its grid: one positive size per column and row.</summary>
    public static bool AreValid(DashLayout layout)
    {
        ArgumentNullException.ThrowIfNull(layout);
        if (layout.ColSizes is null && layout.RowSizes is null)
        {
            return true;
        }

        return layout.ColSizes is { } cols && layout.RowSizes is { } rows &&
            cols.Count == layout.GridCols && rows.Count == layout.GridRows &&
            cols.Count <= MaxTracks && rows.Count <= MaxTracks &&
            cols.All(IsSize) && rows.All(IsSize);
    }

    private static bool IsSize(double size) => double.IsFinite(size) && size > 0;

    // The zoned grid dashes were saved on before they had track sizes: bar spots down both sides
    // and across the top, a 4 x 8 grid either side and a wide centre column whose top three rows
    // the renderer always drew the gear in.
    private static readonly double[] ZoneCols = [40, 68, 68, 68, 68, 176, 68, 68, 68, 68, 40];
    private static readonly double[] ZoneRows = [36, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5];

    /// <summary>
    /// Whether a widget on an old zoned dash sits in a bar spot: the first or last column, or the
    /// top row between them.
    /// </summary>
    public static bool InZonedBarSpot(DashWidget widget)
    {
        ArgumentNullException.ThrowIfNull(widget);
        return widget.Col == 0 || widget.Col == ZoneCols.Length - 1 || widget.Row == 0;
    }

    /// <summary>
    /// Moves a dash saved on the zoned grid onto track sizes of its own without moving a pixel: the
    /// zones' 11 x 9 tracks become its sizes, every page gets the gear the renderer used to draw by
    /// itself, and a widget in a bar spot its page dropped (it was not drawn) goes. Drops every
    /// page's bar setting. Reports whether anything changed so the caller re-persists the dash.
    /// </summary>
    public static bool MigrateZoned(DashLayout layout)
    {
        ArgumentNullException.ThrowIfNull(layout);
        IEnumerable<DashPage> pages = layout.IdlePage is null ? layout.Pages : layout.Pages.Prepend(layout.IdlePage);
        bool changed = false;
        foreach (DashPage page in pages)
        {
            if (layout.LegacyZoned == true)
            {
                page.Widgets.RemoveAll(widget => InDroppedSpot(widget, page.LegacyBars));
                page.Widgets.Add(new DashWidget { Id = FreeId(page, "gear"), Type = "gear", Col = 5, Row = 1, ColSpan = 1, RowSpan = 3 });
                changed = true;
            }

            changed |= page.LegacyBars is not null;
            page.LegacyBars = null;
        }

        if (layout.LegacyZoned == true)
        {
            layout.GridCols = ZoneCols.Length;
            layout.GridRows = ZoneRows.Length;
            layout.ColSizes = [.. ZoneCols];
            layout.RowSizes = [.. ZoneRows];
        }

        changed |= layout.LegacyZoned is not null;
        layout.LegacyZoned = null;
        return changed;
    }

    /// <summary>Whether a widget sat in a bar spot a page that kept <paramref name="bars"/> folded away.</summary>
    private static bool InDroppedSpot(DashWidget widget, string? bars)
    {
        string kept = bars?.ToLowerInvariant() ?? "both";
        bool side = widget.Col == 0 || widget.Col == ZoneCols.Length - 1;
        bool top = !side && widget.Row == 0;
        return (side && kept is "top" or "none") || (top && kept is "sides" or "none");
    }

    private static string FreeId(DashPage page, string id)
    {
        string candidate = id;
        for (int n = 2; page.Widgets.Any(widget => string.Equals(widget.Id, candidate, StringComparison.OrdinalIgnoreCase)); n++)
        {
            candidate = $"{id}-{n}";
        }

        return candidate;
    }
}
