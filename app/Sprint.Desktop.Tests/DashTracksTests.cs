using System.Text.Json;
using Sprint.Desktop.Features.Dashes;
using Xunit;

namespace Sprint.Desktop.Tests;

public sealed class DashTracksTests
{
    [Fact]
    public void ADashTakesOnePositiveSizePerColumnAndRow()
    {
        Assert.True(DashLayoutValidator.IsValid(Layout()));

        DashLayout missing = Layout();
        missing.ColSizes!.RemoveAt(0);
        Assert.False(DashLayoutValidator.IsValid(missing));

        DashLayout zero = Layout();
        zero.RowSizes![3] = 0;
        Assert.False(DashLayoutValidator.IsValid(zero));

        DashLayout half = Layout();
        half.RowSizes = null;
        Assert.False(DashLayoutValidator.IsValid(half));
    }

    [Fact]
    public void AnyWidgetMaySitAnywhereOnTheGrid()
    {
        DashLayout layout = Layout();
        layout.Pages[0].Widgets.Add(new DashWidget { Id = "last", Type = "last_lap", Col = 0, Row = 0, ColSpan = 3, RowSpan = 1 });
        layout.Pages[0].Widgets.Add(new DashWidget { Id = "fuel", Type = "fuel_bar", Col = 9, Row = 0, ColSpan = 1, RowSpan = 9 });

        Assert.True(DashLayoutValidator.IsValid(layout));
    }

    [Fact]
    public void AZonedDashMovesOntoTheZonesTracksWithTheGearItUsedToDrawAndLosesOnlyWhatItDidNotDraw()
    {
        DashLayout layout = JsonSerializer.Deserialize<DashLayout>("""
            { "id": "z", "name": "Z", "zoned": true, "gridCols": 11, "gridRows": 9,
              "pages": [
                { "id": "both", "name": "Both", "widgets": [
                  { "id": "fuel", "type": "fuel_bar", "col": 0, "row": 0, "colSpan": 1, "rowSpan": 9 },
                  { "id": "rpm", "type": "rpm_bar", "col": 1, "row": 0, "colSpan": 9, "rowSpan": 1 } ] },
                { "id": "top", "name": "Top", "bars": "top", "widgets": [
                  { "id": "fuel", "type": "fuel_bar", "col": 0, "row": 0, "colSpan": 1, "rowSpan": 9 },
                  { "id": "rpm", "type": "rpm_bar", "col": 1, "row": 0, "colSpan": 9, "rowSpan": 1 },
                  { "id": "gear", "type": "tc", "col": 1, "row": 1, "colSpan": 1, "rowSpan": 1 } ] }
              ] }
            """)!;

        Assert.True(DashTracks.MigrateZoned(layout));

        Assert.Equal([40, 68, 68, 68, 68, 176, 68, 68, 68, 68, 40], layout.ColSizes);
        Assert.Equal(9, layout.RowSizes!.Count);
        Assert.Equal(["fuel", "rpm", "gear"], layout.Pages[0].Widgets.Select(widget => widget.Id));
        // The page that dropped its side bars loses the bar it did not draw; its gear gets a free id.
        Assert.Equal(["rpm", "gear", "gear-2"], layout.Pages[1].Widgets.Select(widget => widget.Id));
        DashWidget gear = layout.Pages[1].Widgets[^1];
        Assert.Equal(("gear", 5, 1, 1, 3), (gear.Type, gear.Col, gear.Row, gear.ColSpan, gear.RowSpan));
        Assert.True(DashLayoutValidator.IsValid(layout));

        string saved = JsonSerializer.Serialize(layout);
        Assert.DoesNotContain("zoned", saved);
        Assert.DoesNotContain("\"bars\"", saved);
        Assert.False(DashTracks.MigrateZoned(JsonSerializer.Deserialize<DashLayout>(saved)!));
    }

    [Fact]
    public void AZonedDashMovesOntoTheFixedGridWithoutMovingAPixelItsCentreBecomingTwoColumns()
    {
        DashLayout layout = JsonSerializer.Deserialize<DashLayout>("""
            { "id": "z", "name": "Z", "gridCols": 11, "gridRows": 9,
              "colSizes": [40, 68, 68, 68, 68, 176, 68, 68, 68, 68, 40], "rowSizes": [36, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5],
              "pages": [
                { "id": "p", "name": "P", "widgets": [
                  { "id": "fuel", "type": "fuel_bar", "col": 0, "row": 0, "colSpan": 1, "rowSpan": 9 },
                  { "id": "rpm", "type": "rpm_bar", "col": 1, "row": 0, "colSpan": 9, "rowSpan": 1 },
                  { "id": "tc", "type": "tc", "col": 1, "row": 1, "colSpan": 4, "rowSpan": 1 },
                  { "id": "gear", "type": "gear", "col": 5, "row": 1, "colSpan": 1, "rowSpan": 3 },
                  { "id": "abs", "type": "abs", "col": 6, "row": 1, "colSpan": 2, "rowSpan": 1 } ] } ],
              "pitLimiter": { "style": "gear", "widgets": [ { "id": "pit-speed", "type": "speed", "col": 5, "row": 4, "colSpan": 1, "rowSpan": 1 } ] } }
            """)!;

        Assert.True(DashTracks.MoveToFixedGrid(layout));

        Assert.True(DashTracks.IsFixed(layout));
        Assert.Equal(
            [("fuel", 0, 1), ("rpm", 1, 10), ("tc", 1, 4), ("gear", 5, 2), ("abs", 7, 2)],
            layout.Pages[0].Widgets.Select(widget => (widget.Id, widget.Col, widget.ColSpan)));
        Assert.Contains("\"col\":5,\"row\":4,\"colSpan\":2", JsonSerializer.Serialize(layout.ExtensionData!["pitLimiter"]));
        Assert.True(DashLayoutValidator.IsValid(layout));
        Assert.False(DashTracks.MoveToFixedGrid(layout), "once on it, it stays");
    }

    [Fact]
    public void ADashWithResizedTracksSnapsToTheNearestLinesUnlessThatWouldOverlapTwoWidgets()
    {
        // Endurance as a driver resized it: the centre's left line pulled from 312 to 326 px.
        DashLayout resized = Layout();
        (resized.GridCols, resized.ColSizes) = (11, [40, 68, 68, 68, 82.14, 161.86, 68, 68, 68, 68, 40]);
        resized.Pages[0].Widgets =
        [
            new DashWidget { Id = "tc", Type = "tc", Col = 4, Row = 1, ColSpan = 1, RowSpan = 1 },
            new DashWidget { Id = "gear", Type = "gear", Col = 5, Row = 1, ColSpan = 1, RowSpan = 3 },
        ];
        Assert.True(DashTracks.MoveToFixedGrid(resized));
        Assert.Equal([("tc", 4, 1), ("gear", 5, 2)], resized.Pages[0].Widgets.Select(widget => (widget.Id, widget.Col, widget.ColSpan)));

        // Two narrow columns that land on one line would make their widgets overlap: the dash stays.
        DashLayout squeezed = Layout();
        (squeezed.GridCols, squeezed.ColSizes) = (13, [40, 68, 68, 68, 68, 10, 10, 156, 68, 68, 68, 68, 40]);
        squeezed.Pages[0].Widgets =
        [
            new DashWidget { Id = "a", Type = "tc", Col = 5, Row = 1, ColSpan = 1, RowSpan = 1 },
            new DashWidget { Id = "b", Type = "abs", Col = 6, Row = 1, ColSpan = 1, RowSpan = 1 },
        ];
        Assert.False(DashTracks.MoveToFixedGrid(squeezed));
        Assert.Equal(13, squeezed.GridCols);
        Assert.Equal([5, 6], squeezed.Pages[0].Widgets.Select(widget => widget.Col));
    }

    private static DashLayout Layout() => new()
    {
        Id = "d",
        GridCols = DashTracks.Cols,
        GridRows = DashTracks.Rows,
        ColSizes = DashTracks.FixedCols(),
        RowSizes = DashTracks.FixedRows(),
        Pages = [new DashPage { Id = "main", Name = "Main", Widgets = [DashTracks.DefaultGear()] }],
    };
}
