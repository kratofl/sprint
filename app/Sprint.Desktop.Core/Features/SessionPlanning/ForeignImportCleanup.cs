using Sprint.Desktop.Api.Games;
using Sprint.Desktop.Features.Diagnostics;

namespace Sprint.Desktop.Features.SessionPlanning;

/// <param name="Removed">Sessions of other drivers taken out of the corpus, each kept in the backup.</param>
/// <param name="Imported">The driver's own sessions read back from the same results.</param>
public sealed record ForeignImportCleanupResult(int Removed, int Imported)
{
    public static ForeignImportCleanupResult Nothing { get; } = new(0, 0);
}

/// <summary>
/// Takes other drivers' laps out of the corpus, once. Until December 2026 an online result was
/// imported as the first human listed in it, usually a stranger. This moves those sessions to
/// <c>backups/foreign-imports/</c> in the data folder (copying the files back into
/// <c>lap-history/</c> undoes it) and imports the driver's own laps from the results that were
/// imported before; what the driver declined stays declined. Only a session whose result file still
/// proves it another driver's is removed; one whose file is gone stays.
/// <para>
/// Each step can run again: an interrupted pass is finished on the next start, and only a finished
/// one leaves the marker that stops it from running.
/// </para>
/// </summary>
public sealed class ForeignImportCleanup
{
    private readonly ILapHistoryStore _history;
    private readonly ResultsImportLedger _ledger;
    private readonly LapHistoryImportService _importService;
    private readonly ILog _log;
    private readonly string _backupFolder;
    private readonly string _marker;

    public ForeignImportCleanup(ILapHistoryStore history, ResultsImportLedger ledger, string dataRoot, ILog? log = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(dataRoot);
        this._history = history ?? throw new ArgumentNullException(nameof(history));
        this._ledger = ledger ?? throw new ArgumentNullException(nameof(ledger));
        this._log = log ?? NullLog.Instance;
        this._importService = new LapHistoryImportService(history, log);
        this._backupFolder = Path.Combine(dataRoot, "backups", "foreign-imports");
        this._marker = Path.Combine(dataRoot, ".foreign-imports-removed");
    }

    public ForeignImportCleanupResult Run(IResultsImporter importer)
    {
        ArgumentNullException.ThrowIfNull(importer);
        if (File.Exists(this._marker))
        {
            return ForeignImportCleanupResult.Nothing;
        }

        List<LapHistorySession> imported = [.. this._history.LoadAll().Where(session => session.Origin == LapHistoryOrigin.Imported)];
        // A backup without the marker is a pass that was interrupted, perhaps before importing.
        bool interrupted = Directory.Exists(this._backupFolder);
        if (imported.Count == 0 && !interrupted)
        {
            return this.Finish(ForeignImportCleanupResult.Nothing);
        }

        List<ResultsArchiveEntry> entries = [.. importer.ListEntries().Where(this._ledger.WasImported)];
        HashSet<string> strangers = [.. entries
            .Select(entry => importer.ReadAsStranger(entry) is { } stranger ? LapHistoryImportService.SessionId(stranger, entry) : null)
            .OfType<string>()];
        List<string> foreign = [.. imported.Select(session => session.Id).Where(strangers.Contains)];
        if (foreign.Count == 0)
        {
            // If no import reads as the driver's, the game's folder may be missing today, or no solo
            // session names the driver yet: the next start looks again.
            if (!entries.Any(entry => importer.Read(entry) is not null))
            {
                return ForeignImportCleanupResult.Nothing;
            }

            if (!interrupted)
            {
                return this.Finish(ForeignImportCleanupResult.Nothing);
            }
        }

        if (!this.BackUp(imported, foreign) || !this.Remove(foreign))
        {
            return ForeignImportCleanupResult.Nothing;
        }

        LapHistoryImportReport report = this._importService.Import(importer, entries);
        // A result the driver is not in, or that could not be read just now, holds nothing of
        // theirs in the corpus any more: declined, so a search by hand looks at it again.
        this._ledger.MarkDeclined(report.Outcomes.Where(outcome => outcome.Status == LapHistoryImportStatus.Unreadable).Select(outcome => outcome.Entry));

        ForeignImportCleanupResult result = new(foreign.Count, report.ImportedCount);
        HashSet<string> stored = [.. this._history.LoadAll().Select(session => session.Id)];
        // The store logs a failed write rather than throwing it; the next start tries those again.
        return report.Outcomes.All(outcome => outcome.Session is null || stored.Contains(outcome.Session.Id)) ? this.Finish(result) : result;
    }

    /// <summary>Copies the sessions to the backup and reads them back: false, and nothing may be deleted, unless every one is there.</summary>
    private bool BackUp(IReadOnlyList<LapHistorySession> imported, IReadOnlyCollection<string> foreign)
    {
        LocalLapHistoryStore backup = new(this._backupFolder, this._log);
        foreach (LapHistorySession session in imported.Where(session => foreign.Contains(session.Id)))
        {
            backup.Save(session);
        }

        if (!foreign.Except(backup.LoadAll().Select(session => session.Id)).Any())
        {
            return true;
        }

        this._log.Warn($"Other drivers' imported sessions stay: they could not all be backed up to {this._backupFolder}");
        return false;
    }

    /// <summary>Deletes the sessions; false when one is still there (a locked file), which the next start tries again.</summary>
    private bool Remove(IReadOnlyCollection<string> foreign)
    {
        foreach (string id in foreign)
        {
            this._history.Delete(id);
        }

        return !this._history.LoadAll().Select(session => session.Id).Intersect(foreign).Any();
    }

    private ForeignImportCleanupResult Finish(ForeignImportCleanupResult result)
    {
        File.WriteAllText(this._marker, "");
        return result;
    }
}
