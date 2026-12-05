using Sprint.Desktop.Features.Diagnostics;

namespace Sprint.Desktop.Features.Setup;

/// <summary>
/// Watches the game's setup folder while Sprint runs, so a setup the driver saves, changes or
/// deletes in the game shows on the Setups pages without leaving them. A change waits for the
/// folder to settle (the game writes a file in several steps), then looks at it
/// (<see cref="SetupLibrary.Look"/>), which moves <see cref="SetupLibrary.Revision"/> for the
/// page to fetch again. Looks run on the thread pool, never on the watcher's own thread.
/// </summary>
public sealed class SetupWatcher : IDisposable
{
    /// <summary>How long the folder stays quiet before a look.</summary>
    public static readonly TimeSpan DefaultSettle = TimeSpan.FromMilliseconds(500);

    private readonly SetupLibrary _library;
    private readonly TimeSpan _settle;
    private readonly ILog _log;
    private readonly Lock _gate = new();
    private readonly Timer _timer;
    private FileSystemWatcher? _watcher;
    private string? _watched;

    public SetupWatcher(SetupLibrary library, ILog? log = null, TimeSpan? settle = null)
    {
        this._library = library ?? throw new ArgumentNullException(nameof(library));
        this._log = log ?? NullLog.Instance;
        this._settle = settle ?? DefaultSettle;
        this._timer = new Timer(_ => this.LookNow(), null, Timeout.Infinite, Timeout.Infinite);
    }

    /// <summary>
    /// Watches the folder the library reads now; nothing to do while it is the one watched.
    /// Called at start and whenever the Setups list is read, so a game folder the driver changed,
    /// or a setup folder the game created since, is picked up.
    /// </summary>
    public void Follow()
    {
        string? folder = this._library.Folder;
        lock (this._gate)
        {
            if (this._watcher is not null && string.Equals(folder, this._watched, StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            this._watcher?.Dispose();
            this._watcher = null;
            this._watched = folder;
            if (folder is null || !Directory.Exists(folder))
            {
                // A driver who never saved a setup has no folder yet; the next Follow tries again.
                return;
            }

            try
            {
                FileSystemWatcher watcher = new(folder, "*.svm")
                {
                    IncludeSubdirectories = true,
                    NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite,
                };
                watcher.Changed += this.OnChanged;
                watcher.Created += this.OnChanged;
                watcher.Deleted += this.OnChanged;
                watcher.Renamed += this.OnChanged;
                // A watcher that errs (its buffer overflowed, or the folder went away) may have
                // stopped: let the next Follow make a new one, and look once to catch up.
                watcher.Error += (_, args) =>
                {
                    this._log.Warn($"The setup folder watcher at {folder} failed; looking again", args.GetException());
                    this.Drop(watcher);
                    this.Soon();
                };
                watcher.EnableRaisingEvents = true;
                this._watcher = watcher;
            }
            catch (Exception ex) when (ex is IOException or ArgumentException or UnauthorizedAccessException or PlatformNotSupportedException)
            {
                this._log.Warn($"Could not watch the setup folder at {folder}; the Setups page shows changes when opened again", ex);
            }
        }
    }

    public void Dispose()
    {
        lock (this._gate)
        {
            this._watcher?.Dispose();
            this._watcher = null;
        }

        this._timer.Dispose();
    }

    private void OnChanged(object sender, FileSystemEventArgs args) => this.Soon();

    /// <summary>Forgets <paramref name="watcher"/> if it is still the one in use, so <see cref="Follow"/> replaces it.</summary>
    private void Drop(FileSystemWatcher watcher)
    {
        lock (this._gate)
        {
            if (ReferenceEquals(this._watcher, watcher))
            {
                this._watcher = null;
            }
        }

        watcher.Dispose();
    }

    /// <summary>Looks once the folder has been quiet for the settle time; each change restarts the wait.</summary>
    private void Soon()
    {
        try
        {
            this._timer.Change(this._settle, Timeout.InfiniteTimeSpan);
        }
        catch (ObjectDisposedException)
        {
            // A change raised while Sprint shuts down: nothing left to look for.
        }
    }

    private void LookNow()
    {
        try
        {
            this._library.Look();
        }
        catch (Exception ex)
        {
            this._log.Warn("Could not look at the game's setups after they changed", ex);
        }
    }
}
