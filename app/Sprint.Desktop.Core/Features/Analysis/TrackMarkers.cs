namespace Sprint.Desktop.Features.Analysis;

/// <summary>
/// The driver's "Mark this spot" presses (#18): a wheel button drops a marker on the lap being
/// driven, to look at afterwards. A press arrives on the input thread and is only noted here; the lap
/// recorder places it at the car's lap distance on its next frame (<see cref="Take"/>) and, once
/// that lap is filed, hands its markers back (<see cref="File"/>), each becoming one of the
/// driver's own notes in <see cref="LapNotes"/> with <see cref="DefaultText"/> to edit there. A
/// marker on a lap that is never filed goes with it. <see cref="Press"/> and <see cref="Take"/> are
/// thread-safe.
/// </summary>
public sealed class TrackMarkers
{
    /// <summary>What a marker's note says until the driver writes over it.</summary>
    public const string DefaultText = "Marked while driving";

    private readonly LapNotes _notes;
    private readonly Func<string> _author;
    private int _waiting;

    /// <param name="notes">The one store Analysis reads the driver's notes from.</param>
    /// <param name="author">The driver name in Settings, read when a lap's markers are filed.</param>
    public TrackMarkers(LapNotes notes, Func<string> author)
    {
        this._notes = notes ?? throw new ArgumentNullException(nameof(notes));
        this._author = author ?? throw new ArgumentNullException(nameof(author));
    }

    /// <summary>A press of the button (input thread).</summary>
    public void Press() => Interlocked.Exchange(ref this._waiting, 1);

    /// <summary>
    /// Whether the button was pressed since the last call; the recorder places one marker for it
    /// or drops it. Several presses within one frame are one marker: they are the same spot.
    /// </summary>
    public bool Take() => Interlocked.Exchange(ref this._waiting, 0) != 0;

    /// <summary>Files a lap's markers, metres from the line, as notes on that lap.</summary>
    public void File(string sessionId, int lapNumber, IReadOnlyList<double> distancesMeters)
    {
        string author = this._author().Trim();
        foreach (double distance in distancesMeters)
        {
            this._notes.Add(sessionId, lapNumber, distance, DefaultText, author);
        }
    }
}
