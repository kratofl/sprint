using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Features.SessionPlanning;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>
/// Behavior tests for the Session Planner foundation (#99): local store round-trip,
/// plan lifecycle, the single active-tracking slot, and telemetry ingestion. Runs
/// against a throwaway temp root via the real <see cref="LocalSessionPlanStore"/>, so
/// persistence is exercised end-to-end and never touches the user's AppData.
/// </summary>
public sealed class SessionPlannerTests
{
    [Fact]
    public void APlanRemembersWhetherItWasCreatedQuicklyOrPlanned()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            LocalSessionPlanStore store = new LocalSessionPlanStore(root);
            SessionPlannerService service = new SessionPlannerService(store, clock: () => new DateTimeOffset(2026, 8, 1, 12, 0, 0, TimeSpan.Zero));

            SessionPlan quick = service.CreatePlan(new CreatePlanRequest { Name = "Quick", Mode = PlanMode.Quick });
            SessionPlan planned = service.CreatePlan(new CreatePlanRequest { Name = "Planned" });

            Assert.Equal(PlanMode.Quick, quick.Mode);
            // Default is Planned, so a request that says nothing keeps the old meaning.
            Assert.Equal(PlanMode.Planned, planned.Mode);

            // The mode has to survive the modal closing — #102 shows confidence from it.
            IReadOnlyList<SessionPlan> reloaded = new LocalSessionPlanStore(root).LoadAll();
            Assert.Equal(PlanMode.Quick, reloaded.Single(plan => plan.Name == "Quick").Mode);
            Assert.Equal(PlanMode.Planned, reloaded.Single(plan => plan.Name == "Planned").Mode);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void APlanFileWrittenBeforeModesExistedReadsAsPlanned()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            // A pre-existing file has no "mode" key at all; an upgrade must not silently
            // reinterpret the user's saved plans as quick ones.
            File.WriteAllText(
                Path.Combine(root, "old.json"),
                """{"id":"old","name":"Last season","raceLengthFormat":"TimeBased","raceLengthValue":60}""");

            SessionPlan plan = Assert.Single(new LocalSessionPlanStore(root).LoadAll());

            Assert.Equal(PlanMode.Planned, plan.Mode);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    private static readonly DateTimeOffset Now = new(2026, 7, 13, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void LocalStoreRoundTripsPlansAndActivePointerAndIgnoresPointerInLoadAll()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            LocalSessionPlanStore store = new LocalSessionPlanStore(root);
            SessionPlan plan = new SessionPlan { Id = "plan-1", Name = "Spa 6h", Game = "lmu", CreatedAt = Now };
            store.Save(plan);
            store.SaveActivePlanId("plan-1");

            LocalSessionPlanStore reloaded = new LocalSessionPlanStore(root);
            IReadOnlyList<SessionPlan> all = reloaded.LoadAll();

            Assert.Single(all);
            Assert.Equal("Spa 6h", all[0].Name);
            Assert.Equal("plan-1", reloaded.LoadActivePlanId());
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void LocalStoreDeleteRemovesPlanAndClearsActivePointer()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            LocalSessionPlanStore store = new LocalSessionPlanStore(root);
            store.Save(new SessionPlan { Id = "plan-1", CreatedAt = Now });
            store.SaveActivePlanId("plan-1");

            store.Delete("plan-1");

            Assert.Empty(store.LoadAll());
            Assert.Null(store.LoadActivePlanId());
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void LocalStoreSkipsCorruptPlanFileButKeepsOthers()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            LocalSessionPlanStore store = new LocalSessionPlanStore(root);
            store.Save(new SessionPlan { Id = "good", Name = "Keep", CreatedAt = Now });
            File.WriteAllText(Path.Combine(root, "corrupt.json"), "{ not valid json");

            IReadOnlyList<SessionPlan> all = store.LoadAll();

            Assert.Single(all);
            Assert.Equal("good", all[0].Id);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void CreatePlanPersistsAndListsNewestFirst()
    {
        Run((service, _) =>
        {
            SessionPlan first = service.CreatePlan(new CreatePlanRequest { Name = "First" });
            SessionPlan second = service.CreatePlan(new CreatePlanRequest { Name = "Second" });

            Assert.Equal(new[] { second.Id, first.Id }, service.Plans.Select(plan => plan.Id));
            Assert.Equal(PlanStatus.Draft, first.Status);
        });
    }

    [Fact]
    public void CompletedPlansSurviveReloadAsHistory()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            SessionPlannerService service = NewService(root, out _);
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "History" });
            service.StartTracking(plan.Id, SegmentKind.Race);
            service.StopTracking(plan.Id);

            SessionPlannerService reloaded = NewService(root, out _);

            SessionPlan restored = Assert.Single(reloaded.Plans);
            Assert.Equal(PlanStatus.Completed, restored.Status);
            Assert.Null(reloaded.ActivePlan);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void OnlyOnePlanMayHoldTheActiveSlot()
    {
        Run((service, _) =>
        {
            SessionPlan a = service.CreatePlan(new CreatePlanRequest { Name = "A" });
            SessionPlan b = service.CreatePlan(new CreatePlanRequest { Name = "B" });

            service.StartTracking(a.Id, SegmentKind.Qualifying);

            InvalidOperationException ex = Assert.Throws<InvalidOperationException>(() => service.Arm(b.Id));
            Assert.Contains("only one plan can be active", ex.Message, StringComparison.OrdinalIgnoreCase);
            Assert.Equal(a.Id, service.ActivePlan?.Id);
        });
    }

    [Fact]
    public void StartTrackingOpensSegmentAndStopClosesItAndReleasesSlot()
    {
        Run((service, _) =>
        {
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Race" });

            PlanSegment segment = service.StartTracking(plan.Id, SegmentKind.Race);
            Assert.Equal(PlanStatus.Tracking, plan.Status);
            Assert.NotNull(segment.ActualStart);
            Assert.Null(segment.ActualEnd);
            Assert.Same(plan, service.ActivePlan);

            service.StopTracking(plan.Id);
            Assert.Equal(PlanStatus.Completed, plan.Status);
            Assert.NotNull(plan.Segments[0].ActualEnd);
            Assert.Null(service.ActivePlan);

            // Slot released: a second plan can now be tracked.
            SessionPlan next = service.CreatePlan(new CreatePlanRequest { Name = "Next" });
            service.StartTracking(next.Id, SegmentKind.Race);
            Assert.Equal(next.Id, service.ActivePlan?.Id);
        });
    }

    [Fact]
    public void IngestAppendsALapSummaryWhenTheLapCounterAdvances()
    {
        Run((service, _) =>
        {
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Race" });
            PlanSegment segment = service.StartTracking(plan.Id, SegmentKind.Race);

            service.Ingest(Frame(lap: 1, lastLapTime: 0));      // establishes baseline, no lap yet
            service.Ingest(Frame(lap: 2, lastLapTime: 92.5, fuel: 40f)); // lap 1 completed

            LapSummary summary = Assert.Single(segment.Laps);
            Assert.Equal(1, summary.LapNumber);
            Assert.Equal(92.5, summary.LapTimeSeconds);
            Assert.Equal(40d, summary.FuelRemainingLiters);
        });
    }

    [Fact]
    public void CompletedLapValidityDoesNotComeFromTheNewLapCrossingFrame()
    {
        Run((service, _) =>
        {
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Race" });
            PlanSegment segment = service.StartTracking(plan.Id, SegmentKind.Race);

            service.Ingest(Frame(lap: 1, lastLapTime: 0, isValid: true));
            service.Ingest(Frame(lap: 2, lastLapTime: 92.5, isValid: false));

            Assert.True(Assert.Single(segment.Laps).IsValid);
        });
    }

    [Fact]
    public void IngestRaisesRaceFormatMismatchWarningOnceWhenTelemetryDisagrees()
    {
        Run((service, _) =>
        {
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest
            {
                Name = "Race",
                RaceLengthFormat = RaceLengthFormat.TimeBased,
            });
            service.StartTracking(plan.Id, SegmentKind.Race);

            // Telemetry reports a lap-based race (MaxLaps > 0) -> mismatch.
            service.Ingest(Frame(lap: 1, lastLapTime: 0, maxLaps: 20));
            service.Ingest(Frame(lap: 1, lastLapTime: 0, maxLaps: 20));

            PlanWarning warning = Assert.Single(plan.Warnings);
            Assert.Equal("race-format-mismatch", warning.Kind);
        });
    }

    [Fact]
    public void TheMismatchWarningHonoursTheSettingButTheGamesFormatIsAlwaysRecorded()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            bool warn = false;
            SessionPlannerService service = new SessionPlannerService(
                new LocalSessionPlanStore(root),
                clock: () => Now,
                warnOnRaceFormatMismatch: () => warn);
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Race", RaceLengthFormat = RaceLengthFormat.TimeBased });
            PlanSegment segment = service.StartTracking(plan.Id, SegmentKind.Race);

            service.Ingest(Frame(lap: 1, lastLapTime: 0, maxLaps: 20));

            // Off: no warning, but the race card still shows what the game runs.
            Assert.Empty(plan.Warnings);
            Assert.Equal(RaceLengthFormat.LapBased, segment.DetectedRaceFormat);

            warn = true;
            service.Ingest(Frame(lap: 1, lastLapTime: 0, maxLaps: 20));
            Assert.Single(plan.Warnings);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ARaceWithoutAPlannedFormatStillRecordsTheGamesFormat()
    {
        Run((service, _) =>
        {
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Race" });
            PlanSegment segment = service.StartTracking(plan.Id, SegmentKind.Race);

            service.Ingest(Frame(lap: 1, lastLapTime: 0, maxLaps: 0));

            Assert.Equal(RaceLengthFormat.TimeBased, segment.DetectedRaceFormat);
            Assert.Empty(plan.Warnings);
        });
    }

    [Theory]
    [InlineData("", "Spa-Francorchamps", "Porsche 963", "Spa-Francorchamps – Porsche 963")]
    [InlineData("  ", "", "", "New Session Plan")]
    [InlineData(" Sunday race ", "Spa-Francorchamps", "Porsche 963", "Sunday race")]
    public void AnUnnamedPlanGetsTheDerivedName(string name, string track, string car, string expected)
    {
        Run((service, _) =>
        {
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = name, Track = track, Car = car });

            Assert.Equal(expected, plan.Name);
        });
    }

    [Fact]
    public void IngestIsANoOpWhenNoPlanIsTracking()
    {
        Run((service, _) =>
        {
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Idle" });
            service.Ingest(Frame(lap: 5, lastLapTime: 90));
            Assert.Empty(plan.Segments);
        });
    }

    [Fact]
    public void ReconcileDemotesACrashLeftTrackingPlanToAbandonedOnReload()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            SessionPlannerService service = NewService(root, out _);
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Crashed" });
            service.StartTracking(plan.Id, SegmentKind.Race);
            // Simulate a crash: process dies with the plan still Tracking and slot held.

            SessionPlannerService reloaded = NewService(root, out _);

            SessionPlan restored = Assert.Single(reloaded.Plans);
            Assert.Equal(PlanStatus.Abandoned, restored.Status);
            Assert.NotNull(restored.Segments[0].ActualEnd);
            Assert.Null(reloaded.ActivePlan);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void CreatePlanPersistsManualFuelFallbackValues()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            SessionPlannerService service = NewService(root, out _);
            service.CreatePlan(new CreatePlanRequest
            {
                Name = "Spa",
                AvgLapTimeSeconds = 125.4,
                FuelPerLapLiters = 3.4,
            });

            SessionPlannerService reloaded = NewService(root, out _);

            SessionPlan restored = Assert.Single(reloaded.Plans);
            Assert.Equal(125.4, restored.AvgLapTimeSeconds);
            Assert.Equal(3.4, restored.FuelPerLapLiters);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void PlanFilesWrittenBeforeTheFuelFieldsExistedStillLoad()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            File.WriteAllText(
                Path.Combine(root, "old.json"),
                """{"id":"old","name":"Legacy","createdAt":"2026-01-01T00:00:00+00:00"}""");

            SessionPlannerService service = NewService(root, out _);

            SessionPlan restored = Assert.Single(service.Plans);
            Assert.Equal("Legacy", restored.Name);
            Assert.Null(restored.AvgLapTimeSeconds);
            Assert.Null(restored.FuelPerLapLiters);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void DisarmReturnsAnArmedPlanToDraftAndReleasesTheSlot()
    {
        Run((service, _) =>
        {
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Armed" });
            service.Arm(plan.Id);
            Assert.Equal(PlanStatus.Armed, plan.Status);

            service.Disarm(plan.Id);

            Assert.Equal(PlanStatus.Draft, plan.Status);
            Assert.Null(service.ActivePlan);
            Assert.Empty(plan.Segments);

            // The slot is genuinely free: another plan can claim it.
            SessionPlan other = service.CreatePlan(new CreatePlanRequest { Name = "Other" });
            service.Arm(other.Id);
            Assert.Equal(other.Id, service.ActivePlan?.Id);
        });
    }

    [Fact]
    public void DisarmIsANoOpForAPlanThatIsNotArmed()
    {
        Run((service, _) =>
        {
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Tracking" });
            service.StartTracking(plan.Id, SegmentKind.Race);

            service.Disarm(plan.Id);

            Assert.Equal(PlanStatus.Tracking, plan.Status);
            Assert.Equal(plan.Id, service.ActivePlan?.Id);
        });
    }

    [Fact]
    public void ReleaseActiveSlotDisarmsAnArmedPlanAndStopsATrackingOne()
    {
        Run((service, _) =>
        {
            SessionPlan armed = service.CreatePlan(new CreatePlanRequest { Name = "Armed" });
            service.Arm(armed.Id);
            service.ReleaseActiveSlot();
            Assert.Equal(PlanStatus.Draft, armed.Status);
            Assert.Null(service.ActivePlan);

            SessionPlan tracking = service.CreatePlan(new CreatePlanRequest { Name = "Tracking" });
            service.StartTracking(tracking.Id, SegmentKind.Race);
            service.ReleaseActiveSlot();
            Assert.Equal(PlanStatus.Completed, tracking.Status);
            Assert.Null(service.ActivePlan);

            // Releasing with nothing active is harmless.
            service.ReleaseActiveSlot();
            Assert.Null(service.ActivePlan);
        });
    }

    [Fact]
    public void ArmedPlanAutoStartsOnceTheReportedSessionTypeHoldsForASecond()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Race" });
            service.Arm(plan.Id);

            // First sighting only starts the hold.
            service.Ingest(SessionFrame(SessionType.Race));
            Assert.Equal(PlanStatus.Armed, plan.Status);
            Assert.Empty(plan.Segments);

            // Still inside the hold window.
            now = Now.AddMilliseconds(500);
            service.Ingest(SessionFrame(SessionType.Race));
            Assert.Equal(PlanStatus.Armed, plan.Status);

            // Hold satisfied.
            now = Now.AddMilliseconds(1000);
            service.Ingest(SessionFrame(SessionType.Race));

            Assert.Equal(PlanStatus.Tracking, plan.Status);
            PlanSegment segment = Assert.Single(plan.Segments);
            Assert.Equal(SegmentKind.Race, segment.Kind);
            Assert.Equal(SegmentSource.Detected, segment.Source);
            Assert.Equal(DetectionConfidence.Medium, segment.SourceConfidence);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void AFlickeringSessionTypeRestartsTheAutoStartHold()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Race" });
            service.Arm(plan.Id);

            service.Ingest(SessionFrame(SessionType.Race));
            now = Now.AddMilliseconds(900);
            service.Ingest(SessionFrame(SessionType.Practice)); // breaks the run
            now = Now.AddMilliseconds(1800);
            service.Ingest(SessionFrame(SessionType.Race));     // hold starts over here

            Assert.Equal(PlanStatus.Armed, plan.Status);
            Assert.Empty(plan.Segments);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void AutoStartIgnoresQualifyingWhenThePlanSkipsIt()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest
            {
                Name = "Race only",
                QualifyingIncluded = false,
            });
            service.Arm(plan.Id);

            service.Ingest(SessionFrame(SessionType.Qualify));
            now = Now.AddSeconds(5);
            service.Ingest(SessionFrame(SessionType.Qualify));
            Assert.Equal(PlanStatus.Armed, plan.Status);

            // It waits for Race and starts on that instead.
            now = Now.AddSeconds(6);
            service.Ingest(SessionFrame(SessionType.Race));
            now = Now.AddSeconds(7);
            service.Ingest(SessionFrame(SessionType.Race));

            Assert.Equal(PlanStatus.Tracking, plan.Status);
            Assert.Equal(SegmentKind.Race, Assert.Single(plan.Segments).Kind);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void AutoStartStartsQualifyingWhenThePlanIncludesIt()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Weekend" });
            service.Arm(plan.Id);

            service.Ingest(SessionFrame(SessionType.Qualify));
            now = Now.AddSeconds(1);
            service.Ingest(SessionFrame(SessionType.Qualify));

            Assert.Equal(SegmentKind.Qualifying, Assert.Single(plan.Segments).Kind);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ATrackedQualifyingFollowsTheGameIntoTheRaceButNeverBack()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Weekend" });
            service.Arm(plan.Id);
            service.Ingest(SessionFrame(SessionType.Qualify));
            now = Now.AddSeconds(1);
            service.Ingest(SessionFrame(SessionType.Qualify));

            now = Now.AddSeconds(10);
            service.Ingest(SessionFrame(SessionType.Race));
            now = Now.AddSeconds(11);
            service.Ingest(SessionFrame(SessionType.Race));

            Assert.Equal(PlanStatus.Tracking, plan.Status);
            Assert.Collection(
                plan.Segments,
                qualifying => Assert.NotNull(qualifying.ActualEnd),
                race =>
                {
                    Assert.Equal(SegmentKind.Race, race.Kind);
                    Assert.Equal(SegmentSource.Detected, race.Source);
                });

            Hold(service, at => now = at, SessionFrame(SessionType.Qualify), 20, 25);
            Assert.Equal(2, plan.Segments.Count);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ADraftPlanForNoCarAndTrackIsNeverPickedUp()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Draft" });

            service.Ingest(SessionFrame(SessionType.Race));
            now = Now.AddSeconds(5);
            service.Ingest(SessionFrame(SessionType.Race));

            Assert.Equal(PlanStatus.Draft, plan.Status);
            Assert.Empty(plan.Segments);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void TheNewestDraftAtTheGamesCarAndTrackIsArmedWithoutAsking()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan older = service.CreatePlan(new CreatePlanRequest { Name = "Older", Car = "Hypercar Porsche", Track = "Spa" });
            now = Now.AddMinutes(1);
            SessionPlan newest = service.CreatePlan(new CreatePlanRequest { Name = "Newest", Car = "Hypercar Porsche", Track = "Spa" });
            SessionPlan monza = service.CreatePlan(new CreatePlanRequest { Name = "Monza", Car = "Hypercar Porsche", Track = "Monza" });

            // A frame that does not name the car picks nothing.
            service.Ingest(SessionFrame(SessionType.Practice));
            Assert.Null(service.ActivePlan);

            service.Ingest(AtFrame(SessionType.Practice, "Spa"));

            Assert.Equal(PlanStatus.Armed, newest.Status);
            Assert.Equal(PlanStatus.Draft, older.Status);
            Assert.Equal(PlanStatus.Draft, monza.Status);
            Assert.Same(newest, service.ActivePlan);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void AnArmedPlanLetsGoOnceTheGameIsAtAnotherTrackForFiveSeconds()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan spa = service.CreatePlan(new CreatePlanRequest { Name = "Spa", Car = "Hypercar Porsche", Track = "Spa" });
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));
            Assert.Equal(PlanStatus.Armed, spa.Status);

            Hold(service, at => now = at, AtFrame(SessionType.Practice, "Monza"), 0, 4.5);
            Assert.Equal(PlanStatus.Armed, spa.Status);

            now = Now.AddSeconds(5);
            service.Ingest(AtFrame(SessionType.Practice, "Monza"));
            Assert.Equal(PlanStatus.Draft, spa.Status);
            Assert.Null(service.ActivePlan);

            // Letting go by itself is not the driver declining: back at Spa, the plan is armed again.
            now = Now.AddSeconds(6);
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));
            Assert.Equal(PlanStatus.Armed, spa.Status);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void NotThisOneKeepsEveryDraftThereFromBeingPickedUpUntilTheGameHasBeenElsewhere()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan older = service.CreatePlan(new CreatePlanRequest { Name = "Spa earlier", Car = "Hypercar Porsche", Track = "Spa" });
            now = Now.AddSeconds(1);
            SessionPlan declined = service.CreatePlan(new CreatePlanRequest { Name = "Spa", Car = "Hypercar Porsche", Track = "Spa" });
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));
            service.Decline(declined.Id);
            Assert.Equal(PlanStatus.Draft, declined.Status);
            Assert.Null(service.ActivePlan);

            // Still at Spa: neither it nor the older draft there is armed again.
            Hold(service, at => now = at, AtFrame(SessionType.Practice, "Spa"), 2, 10);
            Assert.Null(service.ActivePlan);
            Assert.Equal(PlanStatus.Draft, older.Status);

            // A short visit elsewhere is not enough.
            Hold(service, at => now = at, AtFrame(SessionType.Practice, "Monza"), 11, 14);
            Hold(service, at => now = at, AtFrame(SessionType.Practice, "Spa"), 15, 16);
            Assert.Null(service.ActivePlan);

            // Five seconds elsewhere without a break, and the newest draft at Spa is picked up again.
            Hold(service, at => now = at, AtFrame(SessionType.Practice, "Monza"), 20, 25);
            now = Now.AddSeconds(26);
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));
            Assert.Equal(PlanStatus.Armed, declined.Status);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void MakingAPlanLiftsNotThisOne()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan declined = service.CreatePlan(new CreatePlanRequest { Name = "Spa", Car = "Hypercar Porsche", Track = "Spa" });
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));
            service.Decline(declined.Id);

            now = Now.AddSeconds(1);
            SessionPlan made = service.CreatePlan(new CreatePlanRequest { Name = "Spa again", Car = "Hypercar Porsche", Track = "Spa" });
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));

            Assert.Equal(PlanStatus.Armed, made.Status);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ArmingAPlanByHandLiftsNotThisOne()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan spa = service.CreatePlan(new CreatePlanRequest { Name = "Spa", Car = "Hypercar Porsche", Track = "Spa" });
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));
            service.Decline(spa.Id);

            service.Arm(spa.Id);
            // The planner's own disarm (what letting go does) sets nothing; the next frame picks the plan up.
            service.Disarm(spa.Id);
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));

            Assert.Equal(PlanStatus.Armed, spa.Status);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void OnlyADraftPlanCanBeArmed()
    {
        Run((service, _) =>
        {
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Done" });
            service.StartTracking(plan.Id, SegmentKind.Race);
            Assert.Throws<InvalidOperationException>(() => service.Arm(plan.Id));
            service.StopTracking(plan.Id);
            Assert.Throws<InvalidOperationException>(() => service.Arm(plan.Id));
            Assert.Equal(PlanStatus.Completed, plan.Status);
        });
    }

    [Fact]
    public void FinishingAPlanKeepsTheNextDraftThereFromBeingPickedUpUntilTheGameHasBeenElsewhere()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan next = service.CreatePlan(new CreatePlanRequest { Name = "Spa next", Car = "Hypercar Porsche", Track = "Spa" });
            now = Now.AddMilliseconds(1);
            SessionPlan raced = StartedRace(service, at => now = at);

            service.StopTracking(raced.Id);
            Hold(service, at => now = at, AtFrame(SessionType.Race, "Spa"), 2, 10);
            Assert.Null(service.ActivePlan);

            Hold(service, at => now = at, AtFrame(SessionType.Practice, "Monza"), 11, 16);
            now = Now.AddSeconds(17);
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));
            Assert.Equal(PlanStatus.Armed, next.Status);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ATrackedRaceTheGameLeftWithoutALapIsAbandoned()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Spa", Car = "Hypercar Porsche", Track = "Spa", QualifyingIncluded = false });
            service.Ingest(AtFrame(SessionType.Race, "Spa"));
            service.Ingest(AtFrame(SessionType.Race, "Spa"));
            now = Now.AddSeconds(1);
            service.Ingest(AtFrame(SessionType.Race, "Spa"));
            Assert.Equal(PlanStatus.Tracking, plan.Status);

            // A stray frame of another session does not end the race.
            now = Now.AddSeconds(30);
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));
            now = Now.AddSeconds(30.5);
            service.Ingest(AtFrame(SessionType.Race, "Spa"));
            Assert.Equal(PlanStatus.Tracking, plan.Status);

            // Nor does one, a pause, and another: the hold is broken by the gap between them.
            now = Now.AddSeconds(35);
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));
            now = Now.AddSeconds(45);
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));
            Assert.Equal(PlanStatus.Tracking, plan.Status);

            Hold(service, at => now = at, AtFrame(SessionType.Practice, "Spa"), 45.5, 49.5);
            Assert.Equal(PlanStatus.Tracking, plan.Status);
            now = Now.AddSeconds(50);
            service.Ingest(AtFrame(SessionType.Practice, "Spa"));

            // Five seconds in another session ends it; no race lap was driven, so it was not finished.
            Assert.Equal(PlanStatus.Abandoned, plan.Status);
            Assert.NotNull(Assert.Single(plan.Segments).ActualEnd);
            Assert.Null(service.ActivePlan);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void ADrivenRaceFinishesOnceTheGameIsBackInItsMenu()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan plan = StartedRace(service, at => now = at);

            // No session for five seconds: before a lap it is the grid loading, after one the menu.
            Hold(service, at => now = at, SessionFrame(SessionType.Unknown), 10, 20);
            Assert.Equal(PlanStatus.Tracking, plan.Status);
            RecordLap(service, at => now = at, 30);
            Hold(service, at => now = at, SessionFrame(SessionType.Unknown), 40, 44.5);
            Assert.Equal(PlanStatus.Tracking, plan.Status);
            now = Now.AddSeconds(45);
            service.Ingest(SessionFrame(SessionType.Unknown));

            Assert.Equal(PlanStatus.Completed, plan.Status);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void APlanLeftTrackingAfterARaceWithLapsIsCompletedOnStartup()
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            DateTimeOffset now = Now;
            SessionPlannerService service = NewServiceWithClock(root, () => now);
            SessionPlan plan = StartedRace(service, at => now = at);
            RecordLap(service, at => now = at, 30);

            SessionPlannerService reloaded = NewServiceWithClock(root, () => now);

            SessionPlan restored = Assert.Single(reloaded.Plans);
            Assert.Equal(plan.Id, restored.Id);
            Assert.Equal(PlanStatus.Completed, restored.Status);
            Assert.Null(reloaded.ActivePlan);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    /// <summary>A race at Spa the game has opened (Tracking), nothing recorded yet.</summary>
    private static SessionPlan StartedRace(SessionPlannerService service, Action<DateTimeOffset> setNow)
    {
        SessionPlan plan = service.CreatePlan(new CreatePlanRequest { Name = "Spa", Car = "Hypercar Porsche", Track = "Spa", QualifyingIncluded = false });
        // Picked up on the first frame, then a second of the race opens it.
        Hold(service, setNow, AtFrame(SessionType.Race, "Spa"), 0, 1.5);
        Assert.Equal(PlanStatus.Tracking, plan.Status);
        return plan;
    }

    /// <summary>Drives lap 1 of the race at Spa to the line, <paramref name="at"/> seconds after <see cref="Now"/>.</summary>
    private static void RecordLap(SessionPlannerService service, Action<DateTimeOffset> setNow, double at)
    {
        TelemetryFrame spa = AtFrame(SessionType.Race, "Spa");
        setNow(Now.AddSeconds(at));
        service.Ingest(spa with { Lap = new LapState { CurrentLap = 1 } });
        setNow(Now.AddSeconds(at + 0.5));
        service.Ingest(spa with { Lap = new LapState { CurrentLap = 2, LastLapTime = 125.4 } });
    }

    /// <summary>
    /// Feeds <paramref name="frame"/> every half second from <paramref name="from"/> to
    /// <paramref name="to"/> seconds after <see cref="Now"/>, both included: a game holding it.
    /// </summary>
    private static void Hold(SessionPlannerService service, Action<DateTimeOffset> setNow, TelemetryFrame frame, double from, double to)
    {
        for (double at = from; at <= to; at += 0.5)
        {
            setNow(Now.AddSeconds(at));
            service.Ingest(frame);
        }
    }

    private static TelemetryFrame Frame(
        int lap,
        double lastLapTime,
        float fuel = 0f,
        int maxLaps = 0,
        bool isValid = true) => new()
        {
            Session = new SessionInfo { SessionType = SessionType.Race, MaxLaps = maxLaps },
            Lap = new LapState { CurrentLap = lap, LastLapTime = lastLapTime, IsValid = isValid },
            Car = new CarState { FuelLiters = fuel },
        };

    private static void Run(Action<SessionPlannerService, string> body)
    {
        string root = TestEnv.NewTempDataRoot();
        try
        {
            SessionPlannerService service = NewService(root, out string? storeRoot);
            body(service, storeRoot);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    /// <summary>A service whose clock the test drives, for time-dependent behaviour.</summary>
    private static SessionPlannerService NewServiceWithClock(string root, Func<DateTimeOffset> clock)
    {
        int counter = 0;
        return new SessionPlannerService(
            new LocalSessionPlanStore(root),
            clock: clock,
            idFactory: () => $"id-{++counter}");
    }

    /// <summary>A frame of a Porsche 963 ("Hypercar Porsche") at <paramref name="track"/>.</summary>
    private static TelemetryFrame AtFrame(SessionType type, string track) => new()
    {
        Session = new SessionInfo { SessionType = type, Track = track, Car = "Porsche 963 #6", CarClass = "Hypercar", CarType = "Porsche 963" },
        Lap = new LapState { CurrentLap = 0, LastLapTime = 0 },
    };

    private static TelemetryFrame SessionFrame(SessionType type) => new()
    {
        Session = new SessionInfo { SessionType = type },
        Lap = new LapState { CurrentLap = 0, LastLapTime = 0 },
    };

    private static SessionPlannerService NewService(string root, out string storeRoot)
    {
        storeRoot = root;
        LocalSessionPlanStore store = new LocalSessionPlanStore(root);
        int counter = 0;
        return new SessionPlannerService(
            store,
            clock: () => Now,
            idFactory: () => $"id-{++counter}");
    }
}
