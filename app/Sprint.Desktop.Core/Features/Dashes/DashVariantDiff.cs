using System.Text.Json;
using System.Text.Json.Nodes;

namespace Sprint.Desktop.Features.Dashes;

/// <summary>A widget a version leaves out of page <see cref="PageId"/> because it doesn't fit there, at the place it wants.</summary>
public sealed record DashVariantConflict(string PageId, DashWidget Widget);

/// <summary>
/// A dash version as the difference from what its scope inherits (<see cref="DashVariantChanges"/>),
/// mirrored by <c>designer/variantChanges.ts</c>, which must agree with it exactly
/// (<c>app/Sprint.Desktop.Tests/Fixtures/dash-variant-changes.json</c> pins both). Pure.
///
/// Applying a version's changes: removed ids go, a changed item replaces the one with its id where
/// it sat, an added one comes last, and page settings, added and removed pages and the orders
/// apply. A changed or added item whose id is gone stays as the version's own; a removed id that is
/// gone is ignored. The version's own items win: an inherited stack whose own cell clashes with one
/// of them loses its cell and spans its widgets (<see cref="YieldCells"/>). Then an inherited widget
/// that overlaps one of the version's own (as the page's no-overlap rule says; layers of one stack
/// may overlap), and any widget that breaks a stack's own cell, an empty one too
/// (<see cref="DashWidgetGroups.BreaksStackCell"/>), is left out: it doesn't fit there.
/// </summary>
public static class DashVariantDiff
{
    public const string LapReviewKey = "lapReview";
    public const string PitLimiterKey = "pitLimiter";

    /// <summary>What a version keeps whole when it differs, from the dash's <see cref="DashLayout.ExtensionData"/>.</summary>
    public static IReadOnlyList<string> WholeKeys { get; } = [LapReviewKey, PitLimiterKey];

    /// <summary>A layout with a version laid on, and the widgets that version left out.</summary>
    public sealed record Applied(DashLayout Shown, IReadOnlyList<DashVariantConflict> Conflicts);

    /// <summary>
    /// <paramref name="inherited"/> with <paramref name="changes"/> laid on: a copy sharing what the
    /// changes leave alone, for drawing and checking. Never mutate it; <see cref="Detach"/> it first.
    /// </summary>
    public static Applied Apply(DashLayout inherited, DashVariantChanges changes)
    {
        ArgumentNullException.ThrowIfNull(inherited);
        ArgumentNullException.ThrowIfNull(changes);
        List<DashVariantConflict> conflicts = [];
        HashSet<string> removedPages = new(changes.RemovedPages ?? [], StringComparer.Ordinal);
        List<DashPage> added = changes.AddedPages ?? [];
        HashSet<string> addedIds = new(added.Select(page => page.Id), StringComparer.Ordinal);

        DashPage Changed(DashPage page)
        {
            if (changes.Pages is null || !changes.Pages.TryGetValue(page.Id, out DashPageChanges? pageChanges))
            {
                return page;
            }

            (DashPage next, List<DashWidget> leftOut) = ApplyPage(page, pageChanges);
            conflicts.AddRange(leftOut.Select(widget => new DashVariantConflict(page.Id, widget)));
            return next;
        }

        List<DashPage> pages = [.. inherited.Pages.Where(page => !removedPages.Contains(page.Id) && !addedIds.Contains(page.Id)).Select(Changed), .. added];
        if (changes.PageOrder is { } pageOrder)
        {
            pages = Ordered(pages, pageOrder, page => page.Id);
        }

        DashPage? idle = changes.IdlePage
            ?? (inherited.IdlePage is not { } inheritedIdle || removedPages.Contains(inheritedIdle.Id) ? null : Changed(inheritedIdle));

        DashLayout shown = inherited.WithAlerts(inherited.Alerts);
        shown.Pages = pages;
        shown.IdlePage = idle;
        shown.ExtensionData = WithWhole(inherited.ExtensionData, changes.ExtensionData);
        shown.Variants = null;
        return new Applied(shown, conflicts);
    }

    /// <summary>
    /// The changes that make <paramref name="inherited"/> show as <paramref name="shown"/>: only what
    /// differs. The ids in <paramref name="leftOut"/> were left out for not fitting, so <paramref name="shown"/>
    /// lacks them without the driver removing them. The grid is never compared: a version has none.
    /// </summary>
    public static DashVariantChanges Diff(DashLayout inherited, DashLayout shown, IEnumerable<DashVariantConflict> leftOut)
    {
        ArgumentNullException.ThrowIfNull(inherited);
        ArgumentNullException.ThrowIfNull(shown);
        ArgumentNullException.ThrowIfNull(leftOut);
        Dictionary<string, HashSet<string>> leftOutIds = new(StringComparer.Ordinal);
        foreach (DashVariantConflict conflict in leftOut)
        {
            if (!leftOutIds.TryGetValue(conflict.PageId, out HashSet<string>? ids))
            {
                ids = new HashSet<string>(StringComparer.Ordinal);
                leftOutIds[conflict.PageId] = ids;
            }

            ids.Add(conflict.Widget.Id);
        }

        HashSet<string> LeftOutOn(string pageId) => leftOutIds.TryGetValue(pageId, out HashSet<string>? ids) ? ids : [];

        DashVariantChanges changes = new();
        HashSet<string> shownIds = new(shown.Pages.Select(page => page.Id), StringComparer.Ordinal);
        Dictionary<string, DashPage> inheritedPages = new(StringComparer.Ordinal);
        foreach (DashPage page in inherited.Pages)
        {
            inheritedPages.TryAdd(page.Id, page);
        }

        List<string> removedPages = [.. inherited.Pages.Where(page => !shownIds.Contains(page.Id)).Select(page => page.Id)];
        List<DashPage> addedPages = [.. shown.Pages.Where(page => !inheritedPages.ContainsKey(page.Id))];
        Dictionary<string, DashPageChanges> pages = new(StringComparer.Ordinal);
        foreach (DashPage page in shown.Pages)
        {
            if (inheritedPages.TryGetValue(page.Id, out DashPage? was) && DiffPage(was, page, LeftOutOn(page.Id)) is { IsEmpty: false } pageChanges)
            {
                pages[page.Id] = pageChanges;
            }
        }

        DashPage? inheritedIdle = inherited.IdlePage;
        DashPage? shownIdle = shown.IdlePage;
        if (inheritedIdle is not null && shownIdle is null)
        {
            removedPages.Add(inheritedIdle.Id);
        }

        if (shownIdle is not null && (inheritedIdle is null || inheritedIdle.Id != shownIdle.Id))
        {
            changes.IdlePage = shownIdle;
        }
        else if (shownIdle is not null && inheritedIdle is not null && DiffPage(inheritedIdle, shownIdle, LeftOutOn(shownIdle.Id)) is { IsEmpty: false } idleChanges)
        {
            pages[shownIdle.Id] = idleChanges;
        }

        changes.Pages = pages.Count > 0 ? pages : null;
        changes.AddedPages = addedPages.Count > 0 ? addedPages : null;
        changes.RemovedPages = removedPages.Count > 0 ? removedPages : null;
        List<string> expected = [.. inherited.Pages.Where(page => shownIds.Contains(page.Id)).Concat(addedPages).Select(page => page.Id)];
        List<string> shownOrder = [.. shown.Pages.Select(page => page.Id)];
        if (!SameOrder(shownOrder, expected))
        {
            changes.PageOrder = shownOrder;
        }

        foreach (string key in WholeKeys)
        {
            JsonElement? was = Whole(inherited.ExtensionData, key);
            JsonElement? now = Whole(shown.ExtensionData, key);
            if (!Same(was, now))
            {
                changes.ExtensionData ??= new Dictionary<string, JsonElement>(StringComparer.Ordinal);
                changes.ExtensionData[key] = now ?? JsonSerializer.SerializeToElement<object?>(null);
            }
        }

        return changes;
    }

    /// <summary>
    /// Changes that replace every page <paramref name="inherited"/> has with <paramref name="shown"/>'s,
    /// whole: removed and added. For a version that cannot be told apart item by item.
    /// </summary>
    public static DashVariantChanges Replace(DashLayout inherited, DashLayout shown)
    {
        ArgumentNullException.ThrowIfNull(inherited);
        ArgumentNullException.ThrowIfNull(shown);
        DashVariantChanges changes = Diff(inherited, shown, []);
        List<string> removed = [.. inherited.Pages.Select(page => page.Id)];
        if (inherited.IdlePage is { } idle)
        {
            removed.Add(idle.Id);
        }

        changes.Pages = null;
        changes.PageOrder = null;
        changes.RemovedPages = removed.Count > 0 ? removed : null;
        changes.AddedPages = shown.Pages.Count > 0 ? shown.Pages : null;
        changes.IdlePage = shown.IdlePage;
        return changes;
    }

    /// <summary>Whether a version's changes hold no hole (a null where a page, an item or an id belongs) and only known jumps.</summary>
    public static bool IsWhole(DashVariantChanges changes)
    {
        ArgumentNullException.ThrowIfNull(changes);
        static bool PageWhole(DashPage? page) => page is { Id: not null, Widgets: not null, Groups: not null } && page.Widgets.All(widget => widget is not null) && page.Groups.All(group => group is not null);
        static bool Ids(List<string>? ids) => ids is null || ids.All(id => id is not null);
        // A version's own widgets and groups share one id space per page: an id twice would show
        // one item on the wheel and the other in the designer.
        static bool OwnIdsOnce(DashPageChanges page)
        {
            HashSet<string> seen = new(StringComparer.Ordinal);
            return (page.Widgets ?? []).Select(widget => widget.Id).Concat((page.Groups ?? []).Select(group => group.Id)).All(id => id is not null && seen.Add(id));
        }

        static bool ChangesWhole(DashPageChanges? page) =>
            page is not null && Ids(page.Removed) && Ids(page.Order) && Ids(page.ShowIn)
            && (page.Widgets is null || page.Widgets.All(widget => widget is not null))
            && (page.Groups is null || page.Groups.All(group => group is not null))
            && OwnIdsOnce(page)
            && (page.Jump is null || page.Jump is "outLap" or "flyingLap" or DashPageChanges.NoJump);

        return (changes.Pages ?? []).All(entry => ChangesWhole(entry.Value))
            && (changes.AddedPages ?? []).All(PageWhole)
            && Ids(changes.RemovedPages) && Ids(changes.PageOrder)
            && (changes.IdlePage is null || PageWhole(changes.IdlePage));
    }

    /// <summary>Whether two values hold the same, whatever their key order; null and absent count the same.</summary>
    public static bool Same<T>(T first, T second) =>
        JsonNode.DeepEquals(Canonical(JsonSerializer.SerializeToNode(first)), Canonical(JsonSerializer.SerializeToNode(second)));

    /// <summary>A deep copy, free to change without touching what it came from.</summary>
    public static T Detach<T>(T value) =>
        JsonSerializer.Deserialize<T>(JsonSerializer.SerializeToUtf8Bytes(value)) ?? throw new InvalidOperationException("A copy of a dash came back empty.");

    /// <summary>A copy of a stack without its own cell: it spans its widgets, as stacks did before they had one.</summary>
    private static DashWidgetGroup WithoutCell(DashWidgetGroup group)
    {
        DashWidgetGroup loose = Detach(group);
        loose.Col = null;
        loose.Row = null;
        loose.ColSpan = null;
        loose.RowSpan = null;
        return loose;
    }

    /// <summary>
    /// The page's groups, each inherited stack whose cell clashes with an item in <paramref name="own"/>
    /// (a widget, or a stack's cell: either way round) as a copy without its cell. Its widgets that
    /// still clash are left out after.
    /// </summary>
    private static List<DashWidgetGroup> YieldCells(DashPage page, HashSet<string> own)
    {
        List<(string Id, DashWidgetGroups.GridCell Cell, DashWidgetGroup? Stack, Dictionary<string, string> Layers)> ownItems = [];
        foreach (DashWidget widget in page.Widgets.Where(item => own.Contains(item.Id)))
        {
            ownItems.Add((widget.Id, new DashWidgetGroups.GridCell(widget.Col, widget.Row, widget.ColSpan, widget.RowSpan), null, DashWidgetGroups.StackLayers(page, widget)));
        }

        foreach (DashWidgetGroup group in page.Groups.Where(item => own.Contains(item.Id)))
        {
            if (DashWidgetGroups.Cell(group) is { } cell)
            {
                ownItems.Add((group.Id, cell, group, DashWidgetGroups.StackLayers(page, group)));
            }
        }

        List<DashWidgetGroup> groups = [];
        foreach (DashWidgetGroup group in page.Groups)
        {
            if (own.Contains(group.Id) || DashWidgetGroups.Cell(group) is not { } cell)
            {
                groups.Add(group);
                continue;
            }

            Dictionary<string, string> layers = DashWidgetGroups.StackLayers(page, group);
            bool clashes = ownItems.Any(item =>
                DashWidgetGroups.BreaksCellOf(page, group, cell, item.Cell, item.Id, item.Layers) ||
                (item.Stack is { } stack && DashWidgetGroups.BreaksCellOf(page, stack, item.Cell, cell, group.Id, layers)));
            groups.Add(clashes ? WithoutCell(group) : group);
        }

        return groups;
    }

    /// <summary>One page the version changes, as it shows; with the widgets left out for not fitting.</summary>
    private static (DashPage Page, List<DashWidget> LeftOut) ApplyPage(DashPage page, DashPageChanges changes)
    {
        HashSet<string> removed = new(changes.Removed ?? [], StringComparer.Ordinal);
        List<DashWidget> ownWidgets = changes.Widgets ?? [];
        List<DashWidgetGroup> ownGroups = changes.Groups ?? [];
        List<DashWidget> widgets = Merge(page.Widgets, ownWidgets, widget => widget.Id, [.. ownGroups.Select(group => group.Id)], removed);
        List<DashWidgetGroup> groups = Merge(page.Groups, ownGroups, group => group.Id, [.. ownWidgets.Select(widget => widget.Id)], removed);
        if (changes.Order is { } order)
        {
            widgets = Ordered(widgets, order, widget => widget.Id);
            groups = Ordered(groups, order, group => group.Id);
        }

        // A copy of the page's own fields; its widgets and groups are the merged lists, shared.
        DashPage next = Detach(new DashPage
        {
            Id = page.Id,
            Name = page.Name,
            LegacyWidgetStacks = page.LegacyWidgetStacks,
            ShowIn = page.ShowIn,
            Jump = page.Jump,
            LegacyBars = page.LegacyBars,
            ExtensionData = page.ExtensionData,
        });
        (next.Widgets, next.Groups) = Mend(widgets, groups);
        if (changes.Name is not null)
        {
            next.Name = changes.Name;
        }

        if (changes.ShowIn is not null)
        {
            next.ShowIn = changes.ShowIn.Count > 0 ? [.. changes.ShowIn] : null;
        }

        if (changes.Jump is not null)
        {
            next.Jump = changes.Jump switch
            {
                "outLap" => DashPageJump.OutLap,
                "flyingLap" => DashPageJump.FlyingLap,
                _ => null,
            };
        }

        // The version's own items win over the cells of stacks it inherits. Then stacks claim their own
        // cells and the version's own widgets theirs, before what it inherits; a widget in the way is left out.
        HashSet<string> own = new(ownWidgets.Select(widget => widget.Id), StringComparer.Ordinal);
        next.Groups = YieldCells(next, [.. own, .. ownGroups.Select(group => group.Id)]);
        List<(DashWidget Widget, Dictionary<string, string> Layers)> kept = [];
        List<DashWidget> leftOut = [];
        foreach (DashWidget widget in next.Widgets.Where(item => own.Contains(item.Id)).Concat(next.Widgets.Where(item => !own.Contains(item.Id))))
        {
            Dictionary<string, string> layers = DashWidgetGroups.StackLayers(next, widget);
            DashWidgetGroups.GridCell cell = new(widget.Col, widget.Row, widget.ColSpan, widget.RowSpan);
            if (kept.Any(other => DashLayoutEditor.Intersects(other.Widget, widget) && !DashWidgetGroups.MayOverlap(layers, other.Layers)) ||
                DashWidgetGroups.BreaksStackCell(next, cell, widget.Id, layers))
            {
                leftOut.Add(widget);
            }
            else
            {
                kept.Add((widget, layers));
            }
        }

        if (leftOut.Count > 0)
        {
            next.Widgets = [.. next.Widgets.Where(widget => !leftOut.Contains(widget))];
        }

        return (next, leftOut);
    }

    /// <summary><paramref name="inherited"/> with the version's <paramref name="own"/> items in place of theirs (by id, of either kind) and the rest after; removed ids dropped.</summary>
    private static List<T> Merge<T>(IEnumerable<T> inherited, List<T> own, Func<T, string> id, HashSet<string> otherKind, HashSet<string> removed)
    {
        Dictionary<string, T> mine = new(StringComparer.Ordinal);
        foreach (T item in own)
        {
            mine.TryAdd(id(item), item);
        }

        HashSet<string> placed = new(StringComparer.Ordinal);
        List<T> result = [];
        foreach (T item in inherited)
        {
            string itemId = id(item);
            if (removed.Contains(itemId) || otherKind.Contains(itemId) || placed.Contains(itemId))
            {
                continue;
            }

            if (mine.TryGetValue(itemId, out T? replaced))
            {
                result.Add(replaced);
                placed.Add(itemId);
            }
            else
            {
                result.Add(item);
            }
        }

        foreach (T item in own)
        {
            if (placed.Add(id(item)))
            {
                result.Add(item);
            }
        }

        return result;
    }

    /// <summary>
    /// Mends what the inherited layout changed under the version: a group's parent or a widget's
    /// group that no longer exists goes (the item sits on the page), and so does each parent link of
    /// a cycle. A mended item is a copy; the rest are shared.
    /// </summary>
    private static (List<DashWidget> Widgets, List<DashWidgetGroup> Groups) Mend(List<DashWidget> widgets, List<DashWidgetGroup> groups)
    {
        HashSet<string> ids = new(groups.Select(group => group.Id), StringComparer.Ordinal);
        List<DashWidgetGroup> mended = [.. groups.Select(group => group.Parent is null || ids.Contains(group.Parent) ? group : Loose(group))];
        Dictionary<string, string?> parents = new(StringComparer.Ordinal);
        foreach (DashWidgetGroup group in mended)
        {
            parents.TryAdd(group.Id, group.Parent);
        }

        bool InCycle(string id)
        {
            HashSet<string> seen = new(StringComparer.Ordinal);
            for (string? at = parents.GetValueOrDefault(id); at is not null; at = parents.GetValueOrDefault(at))
            {
                if (at == id)
                {
                    return true;
                }

                if (!seen.Add(at))
                {
                    return false;
                }
            }

            return false;
        }

        HashSet<string> cycling = new(mended.Where(group => InCycle(group.Id)).Select(group => group.Id), StringComparer.Ordinal);
        mended = [.. mended.Select(group => cycling.Contains(group.Id) ? Loose(group) : group)];
        List<DashWidget> mendedWidgets = [.. widgets.Select(widget =>
        {
            if (widget.Group is null || ids.Contains(widget.Group))
            {
                return widget;
            }

            DashWidget loose = Detach(widget);
            loose.Group = null;
            return loose;
        })];
        return (mendedWidgets, mended);
    }

    private static DashWidgetGroup Loose(DashWidgetGroup group)
    {
        DashWidgetGroup loose = Detach(group);
        loose.Parent = null;
        return loose;
    }

    /// <summary><paramref name="items"/> in <paramref name="order"/>'s order (an id named twice counts where it is last); one it does not name keeps its place after those it does.</summary>
    private static List<T> Ordered<T>(List<T> items, List<string> order, Func<T, string> id)
    {
        Dictionary<string, int> index = new(StringComparer.Ordinal);
        for (int at = 0; at < order.Count; at++)
        {
            index[order[at]] = at;
        }

        return [.. items.OrderBy(item => index.TryGetValue(id(item), out int at) ? at : int.MaxValue)];
    }

    private static List<string> ItemIds(DashPage page) => [.. page.Widgets.Select(widget => widget.Id).Concat(page.Groups.Select(group => group.Id))];

    /// <summary>Whether <paramref name="items"/>, kept to the ids both share, run in the same order as <paramref name="wanted"/>.</summary>
    private static bool SameOrder(List<string> items, List<string> wanted)
    {
        HashSet<string> both = new(items.Where(wanted.Contains), StringComparer.Ordinal);
        return items.Where(both.Contains).SequenceEqual(wanted.Where(both.Contains));
    }

    /// <summary>What <paramref name="shown"/> changes of <paramref name="inherited"/>, one page; <paramref name="leftOut"/> ids are no removals.</summary>
    private static DashPageChanges DiffPage(DashPage inherited, DashPage shown, HashSet<string> leftOut)
    {
        DashPageChanges changes = new();
        HashSet<string> shownIds = new(ItemIds(shown), StringComparer.Ordinal);
        List<string> removed = [.. ItemIds(inherited).Where(id => !shownIds.Contains(id) && !leftOut.Contains(id))];
        List<DashWidget> widgets = [.. shown.Widgets.Where(widget => inherited.Widgets.FirstOrDefault(item => item.Id == widget.Id) is not { } was || !Same(was, widget))];
        // A stack shown without its cell is as YieldCells showed it, no change of the version's.
        List<DashWidgetGroup> groups = [.. shown.Groups.Where(group => inherited.Groups.FirstOrDefault(item => item.Id == group.Id) is not { } was || !(Same(was, group) || Same(WithoutCell(was), group)))];
        changes.Removed = removed.Count > 0 ? removed : null;
        changes.Widgets = widgets.Count > 0 ? widgets : null;
        changes.Groups = groups.Count > 0 ? groups : null;

        DashPage applied = ApplyPage(inherited, changes).Page;
        if (!SameOrder([.. shown.Widgets.Select(widget => widget.Id)], [.. applied.Widgets.Select(widget => widget.Id)])
            || !SameOrder([.. shown.Groups.Select(group => group.Id)], [.. applied.Groups.Select(group => group.Id)]))
        {
            changes.Order = ItemIds(shown);
        }

        if (shown.Name != inherited.Name)
        {
            changes.Name = shown.Name;
        }

        if (!(inherited.ShowIn ?? []).SequenceEqual(shown.ShowIn ?? []))
        {
            changes.ShowIn = [.. shown.ShowIn ?? []];
        }

        if (JumpName(inherited.Jump) != JumpName(shown.Jump))
        {
            changes.Jump = JumpName(shown.Jump);
        }

        return changes;
    }

    private static string JumpName(DashPageJump? jump) => jump switch
    {
        DashPageJump.OutLap => "outLap",
        DashPageJump.FlyingLap => "flyingLap",
        _ => DashPageChanges.NoJump,
    };

    /// <summary>A whole value a layout keeps in its extension data; null when absent or null.</summary>
    private static JsonElement? Whole(Dictionary<string, JsonElement>? extension, string key) =>
        extension is not null && extension.TryGetValue(key, out JsonElement value) && value.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined) ? value : null;

    /// <summary>The dash's extension data with the version's lap review and pit limiter in place of its own (a null one taking it away).</summary>
    private static Dictionary<string, JsonElement>? WithWhole(Dictionary<string, JsonElement>? inherited, Dictionary<string, JsonElement>? changes)
    {
        if (changes is null || !WholeKeys.Any(changes.ContainsKey))
        {
            return inherited;
        }

        Dictionary<string, JsonElement> result = inherited is null ? new(StringComparer.Ordinal) : new(inherited);
        foreach (string key in WholeKeys)
        {
            if (!changes.TryGetValue(key, out JsonElement value))
            {
                continue;
            }

            if (value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
            {
                result.Remove(key);
            }
            else
            {
                result[key] = value;
            }
        }

        return result.Count > 0 ? result : null;
    }

    /// <summary>A JSON value with its object keys sorted and its null fields dropped, so two copies compare by content.</summary>
    private static JsonNode? Canonical(JsonNode? node) => node switch
    {
        JsonObject obj => new JsonObject(obj
            .Where(entry => entry.Value is not null && entry.Value.GetValueKind() != JsonValueKind.Null)
            .OrderBy(entry => entry.Key, StringComparer.Ordinal)
            .Select(entry => KeyValuePair.Create(entry.Key, Canonical(entry.Value)))),
        JsonArray array => new JsonArray([.. array.Select(Canonical)]),
        null => null,
        _ => node.GetValueKind() == JsonValueKind.Null ? null : node.DeepClone(),
    };
}
