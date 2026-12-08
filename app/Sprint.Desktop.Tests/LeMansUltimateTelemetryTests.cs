using Sprint.Desktop.Api.Telemetry;
using Sprint.Games.LeMansUltimate;
using Xunit;

namespace Sprint.Desktop.Tests;

public sealed class LeMansUltimateTelemetryTests
{
    private static byte[] EmptyLmuBuffer()
    {
        return new byte[LmuBinary.TotalBufferSize];
    }

    private static void WriteInt32(byte[] buffer, int offset, int value) =>
        BitConverter.TryWriteBytes(buffer.AsSpan(offset, sizeof(int)), value);

    private static void WriteDouble(byte[] buffer, int offset, double value) =>
        BitConverter.TryWriteBytes(buffer.AsSpan(offset, sizeof(double)), value);

    private static void WriteSingle(byte[] buffer, int offset, float value) =>
        BitConverter.TryWriteBytes(buffer.AsSpan(offset, sizeof(float)), value);

    private static void WriteBool(byte[] buffer, int offset, bool value) =>
        buffer[offset] = value ? (byte)1 : (byte)0;

    private static void WriteString(byte[] buffer, int offset, int length, string value)
    {
        byte[] bytes = System.Text.Encoding.UTF8.GetBytes(value);
        bytes.AsSpan(0, Math.Min(bytes.Length, length)).CopyTo(buffer.AsSpan(offset, length));
    }

    [Fact]
    public void Lmu_offsets_match_shared_memory_interface_layout()
    {
        Assert.Equal(332, LmuBinary.GenericSize);
        Assert.Equal(548, LmuBinary.ScoringInfoSize);
        Assert.Equal(584, LmuBinary.VehicleScoringSize);
        Assert.Equal(1888, LmuBinary.VehicleTelemetrySize);
        Assert.Equal(1632, LmuBinary.ScoringStart);
        Assert.Equal(2192, LmuBinary.VehicleScoringBase);
        Assert.Equal(128464, LmuBinary.TelemetryStart);
        Assert.Equal(128465, LmuBinary.PlayerIndexOffset);
        Assert.Equal(128466, LmuBinary.PlayerHasVehicleOffset);
        Assert.Equal(128468, LmuBinary.TelemetryInfoBase);
        Assert.Equal(324820, LmuBinary.TotalBufferSize);
    }

    [Fact]
    public void Lmu_source_reports_total_session_time_separately_from_elapsed_time()
    {
        byte[] buffer = EmptyLmuBuffer();
        // mCurrentET (elapsed) @68 and mEndET (total) @76, per ScoringInfoV01 under
        // #pragma pack(4) — the layout whose field walk also reproduces the struct's
        // documented 548-byte size.
        WriteDouble(buffer, LmuBinary.ScoringStart + 68, 300.0);
        WriteDouble(buffer, LmuBinary.ScoringStart + 76, 5400.0);
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame? frame));
        Assert.Equal(300.0, frame.Session.SessionTime);
        Assert.Equal(5400.0, frame.Session.TotalSessionTime);
    }

    [Theory]
    [InlineData(0.0)]
    [InlineData(-120.0)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    [InlineData(200000.0)]
    public void Lmu_source_reports_an_implausible_session_length_as_unknown(double endElapsedTime)
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteDouble(buffer, LmuBinary.ScoringStart + 68, 300.0);
        WriteDouble(buffer, LmuBinary.ScoringStart + 76, endElapsedTime);
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame? frame));
        Assert.Null(frame.Session.TotalSessionTime);
    }

    [Fact]
    public void Lmu_source_keeps_a_twenty_four_hour_race_as_a_plausible_session_length()
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteDouble(buffer, LmuBinary.ScoringStart + 76, 24 * 60 * 60.0);
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame? frame));
        Assert.Equal(86400.0, frame.Session.TotalSessionTime);
    }

    [Fact]
    public void Lmu_source_reports_the_time_remaining_in_a_timed_session()
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteDouble(buffer, LmuBinary.ScoringStart + 68, 4200.0);
        WriteDouble(buffer, LmuBinary.ScoringStart + 76, 5400.0);
        // mSessionTimeRemaining @340, reached by walking ScoringInfoV01 under pack(4);
        // the same walk lands the trailing vehicle pointer exactly on the struct's
        // documented 548-byte size.
        WriteSingle(buffer, LmuBinary.ScoringStart + 340, 1200.5f);
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame? frame));
        Assert.Equal(1200.5, frame.Session.SessionTimeRemaining!.Value, precision: 3);
    }

    [Theory]
    [InlineData(int.MaxValue)]
    [InlineData(-1)]
    public void Lmu_source_reports_a_session_without_a_lap_limit_as_zero_laps(int maxLaps)
    {
        byte[] buffer = EmptyLmuBuffer();
        // LMU writes int.MaxValue here for a timed or open session.
        WriteInt32(buffer, LmuBinary.ScoringStart + 84, maxLaps);
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame? frame));
        Assert.Equal(0, frame.Session.MaxLaps);
    }

    [Fact]
    public void Lmu_source_reports_no_time_remaining_when_the_session_has_no_known_length()
    {
        byte[] buffer = EmptyLmuBuffer();
        // A lap-based session: 31 laps, no end time. Whatever the remaining-time field
        // holds is leftover noise, not a countdown.
        WriteInt32(buffer, LmuBinary.ScoringStart + 84, 31);
        WriteSingle(buffer, LmuBinary.ScoringStart + 340, 900f);
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame? frame));
        Assert.Equal(31, frame.Session.MaxLaps);
        Assert.Null(frame.Session.TotalSessionTime);
        Assert.Null(frame.Session.SessionTimeRemaining);
    }

    [Theory]
    [InlineData(-30f)]
    [InlineData(float.NaN)]
    [InlineData(9000f)]
    public void Lmu_source_reports_an_implausible_time_remaining_as_unknown(float remaining)
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteDouble(buffer, LmuBinary.ScoringStart + 76, 5400.0);
        WriteSingle(buffer, LmuBinary.ScoringStart + 340, remaining);
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame? frame));
        Assert.Equal(5400.0, frame.Session.TotalSessionTime);
        Assert.Null(frame.Session.SessionTimeRemaining);
    }

    [Fact]
    public void Lmu_source_reports_the_track_length_and_treats_a_missing_one_as_unknown()
    {
        byte[] withLength = EmptyLmuBuffer();
        WriteDouble(withLength, LmuBinary.ScoringStart + 88, 7004.0);
        using LeMansUltimateTelemetrySource known = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(withLength));
        known.Connect();

        using LeMansUltimateTelemetrySource unknown = new LeMansUltimateTelemetrySource(
            new InMemoryLmuSnapshotProvider(EmptyLmuBuffer()));
        unknown.Connect();

        Assert.True(known.TryRead(out TelemetryFrame? knownFrame));
        Assert.Equal(7004.0, knownFrame.Session.TrackLengthMeters);
        Assert.True(unknown.TryRead(out TelemetryFrame? unknownFrame));
        Assert.Null(unknownFrame.Session.TrackLengthMeters);
    }

    [Fact]
    public void Lmu_mapper_splits_the_last_lap_into_per_sector_durations()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper();
        // The sim reports cumulative sector marks: S1, then S1+S2. The third sector is
        // whatever the lap time has left.
        LmuParsedFrame parsed = CreateInCarParsedFrame(lapNumber: 4) with
        {
            Scoring = new LmuVehicleScoring
            {
                LapDistance = 3502.0,
                CountLapFlag = 2,
                LastSector1 = 30.5,
                LastSector2 = 75.25,
                LastLapTime = 131.0,
            },
        };

        TelemetryFrame frame = mapper.Map(parsed);

        Assert.Equal([30.5, 44.75, 55.75], frame.Lap.LastLapSectorsSeconds);
    }

    [Fact]
    public void Lmu_mapper_reports_no_sectors_when_the_marks_are_not_yet_credible()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper();
        LmuParsedFrame parsed = CreateInCarParsedFrame(lapNumber: 1) with
        {
            Scoring = new LmuVehicleScoring
            {
                LapDistance = 3502.0,
                CountLapFlag = 2,
                // Out lap: no sector marks and no completed lap time yet.
                LastSector1 = 0,
                LastSector2 = 0,
                LastLapTime = 0,
            },
        };

        Assert.Empty(mapper.Map(parsed).Lap.LastLapSectorsSeconds);
    }

    [Fact]
    public void Lmu_source_reports_the_conditions_a_session_is_run_under()
    {
        byte[] buffer = EmptyLmuBuffer();
        // mAvgPathWetness @332, mIsFixedSetup @348, mTrackGripLevel @349 — the same
        // pack(4) walk that lands ScoringInfoV01 on its documented 548-byte size.
        WriteDouble(buffer, LmuBinary.ScoringStart + 332, 0.35);
        WriteBool(buffer, LmuBinary.ScoringStart + 348, true);
        buffer[LmuBinary.ScoringStart + 349] = 92;
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame? frame));
        Assert.Equal(0.35, frame.Conditions.PathWetness!.Value, precision: 3);
        Assert.True(frame.Conditions.FixedSetup);
        Assert.Equal(92, frame.Conditions.TrackGripLevel);
        // Fuel and tyre multipliers live in PhysicsOptionsV01, which the shared-memory
        // layout does not publish. The corpus field exists and stays honest about that.
        Assert.Null(frame.Conditions.FuelMultiplier);
        Assert.Null(frame.Conditions.TireMultiplier);
    }

    [Fact]
    public void Lmu_parser_reads_in_realtime_rather_than_the_start_light_count()
    {
        byte[] buffer = EmptyLmuBuffer();
        // mNumRedLights @114 is a track property and is routinely non-zero, so reading it
        // as mInRealtime @115 claims the driver is on track whenever they are at the
        // monitor with a car assigned — and hands stale telemetry to every consumer.
        buffer[LmuBinary.ScoringStart + 114] = 5;
        WriteBool(buffer, LmuBinary.ScoringStart + 115, false);
        WriteBool(buffer, LmuBinary.PlayerHasVehicleOffset, true);

        LmuParsedFrame parsed = LmuParser.Parse(buffer);

        Assert.False(parsed.ScoringInfo.InRealtime);
        Assert.False(parsed.PlayerInCar);
    }

    [Fact]
    public void Lmu_mapper_carries_the_car_class_from_scoring_while_in_car()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper();
        LmuParsedFrame parsed = CreateInCarParsedFrame(lapNumber: 3) with
        {
            Scoring = new LmuVehicleScoring
            {
                VehicleClass = "Hypercar",
                LapDistance = 3502.0,
                CountLapFlag = 2
            }
        };

        TelemetryFrame frame = mapper.Map(parsed);

        Assert.Equal("Peugeot 9X8", frame.Session.Car);
        Assert.Equal("Hypercar", frame.Session.CarClass);
    }

    [Fact]
    public void Lmu_source_reports_the_lobby_car_before_the_driver_enters_the_cockpit()
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteString(buffer, LmuBinary.ScoringStart, 64, "Spa");
        WriteInt32(buffer, LmuBinary.ScoringStart + 104, 3);
        // The player is the third entry in the lobby and the sim says so with mIsPlayer,
        // so the car is available from scoring with no cockpit and no telemetry block.
        int playerVehicle = LmuBinary.VehicleScoringBase + 2 * LmuBinary.VehicleScoringSize;
        WriteString(buffer, playerVehicle + 36, 64, "Porsche 963");
        WriteBool(buffer, playerVehicle + 196, true);
        WriteString(buffer, playerVehicle + 200, 32, "Hypercar");
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame? frame));
        Assert.False(frame.Session.InCar);
        Assert.Equal("Spa", frame.Session.Track);
        Assert.Equal("Porsche 963", frame.Session.Car);
        Assert.Equal("Hypercar", frame.Session.CarClass);
    }

    [Fact]
    public void Lmu_null_string_stops_at_first_zero_byte()
    {
        Span<byte> bytes = stackalloc byte[] { (byte)'L', (byte)'M', (byte)'U', 0, (byte)'X' };

        Assert.Equal("LMU", LmuBinary.ReadNullTerminatedString(bytes));
    }

    [Fact]
    public void Lmu_binary_reads_little_endian_primitives()
    {
        Span<byte> bytes = stackalloc byte[16];
        BitConverter.TryWriteBytes(bytes[0..8], 123.25d);
        BitConverter.TryWriteBytes(bytes[8..12], 42);
        BitConverter.TryWriteBytes(bytes[12..16], 12.5f);

        Assert.Equal(123.25d, LmuBinary.ReadDouble(bytes, 0));
        Assert.Equal(42, LmuBinary.ReadInt32(bytes, 8));
        Assert.Equal(12.5f, LmuBinary.ReadSingle(bytes, 12));
    }

    [Fact]
    public void In_memory_lmu_provider_copies_exact_snapshot_bytes()
    {
        byte[] snapshot = EmptyLmuBuffer();
        snapshot[123] = 77;
        using InMemoryLmuSnapshotProvider provider = new InMemoryLmuSnapshotProvider(snapshot);
        byte[] destination = new byte[LmuBinary.TotalBufferSize];

        provider.Open();
        provider.CopySnapshot(destination);

        Assert.Equal(snapshot, destination);
        Assert.True(provider.IsOpen);
    }

    [Fact]
    public void Lmu_source_connects_reads_and_publishes_connected_status()
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteString(buffer, LmuBinary.ScoringStart, 64, "Spa");
        WriteInt32(buffer, LmuBinary.ScoringStart + 64, 10);
        WriteDouble(buffer, LmuBinary.ScoringStart + 68, 200.0);
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));

        source.Connect();
        bool fresh = source.TryRead(out TelemetryFrame? frame);

        Assert.True(fresh);
        Assert.Equal("Le Mans Ultimate", source.Name);
        Assert.Equal(Sprint.Desktop.Api.Telemetry.TelemetryConnectionState.Connected, source.Status.State);
        Assert.NotNull(source.Status.LastFrameAt);
        Assert.True(source.Status.LastFrameValid);
        Assert.Equal("Spa", frame.Session.Track);
        Assert.Same(source.Current, frame);

        DateTimeOffset? lastFrameAt = source.Status.LastFrameAt;
        source.Connect();
        Assert.Equal(lastFrameAt, source.Status.LastFrameAt);
        Assert.True(source.Status.LastFrameValid);
    }

    [Fact]
    public void Lmu_source_exposes_driver_inputs_instead_of_filtered_vehicle_controls()
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteBool(buffer, LmuBinary.ScoringStart + 115, true);
        buffer[LmuBinary.PlayerIndexOffset] = 0;
        WriteBool(buffer, LmuBinary.PlayerHasVehicleOffset, true);

        int telemetry = LmuBinary.TelemetryInfoBase;
        WriteDouble(buffer, telemetry + 388, 0.9);
        WriteDouble(buffer, telemetry + 396, 0.4);
        WriteDouble(buffer, telemetry + 404, -0.3);
        WriteDouble(buffer, telemetry + 412, 0.2);
        WriteDouble(buffer, telemetry + 420, 0.55);
        WriteDouble(buffer, telemetry + 428, 0.15);
        WriteDouble(buffer, telemetry + 436, -0.1);
        WriteDouble(buffer, telemetry + 444, 0.05);

        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame? frame));
        Assert.Equal(0.9f, frame.Car.Throttle);
        Assert.Equal(0.4f, frame.Car.Brake);
        Assert.Equal(-0.3f, frame.Car.Steering);
        Assert.Equal(0.2f, frame.Car.Clutch);
    }

    [Fact]
    public void Lmu_source_reads_the_car_model_class_championship_and_what_reached_the_car()
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteBool(buffer, LmuBinary.ScoringStart + 115, true);
        buffer[LmuBinary.PlayerIndexOffset] = 0;
        WriteBool(buffer, LmuBinary.PlayerHasVehicleOffset, true);

        // Offsets walked through TelemInfoV01 under #pragma pack(4): the walk reproduces every
        // offset the parser already reads and ends the struct at 1888.
        int telemetry = LmuBinary.TelemetryInfoBase;
        WriteString(buffer, telemetry + 32, 64, "DKR Engineering #3:ELMS26");
        WriteDouble(buffer, telemetry + 420, 0.55);
        WriteDouble(buffer, telemetry + 428, 0.15);
        WriteString(buffer, telemetry + 796, 30, "Oreca 07");
        buffer[telemetry + 826] = 0x02; // IP_VehicleClass::LMP2_ELMS
        buffer[telemetry + 827] = 0x11; // IP_VehicleChampionship::ELMS_2026

        using LeMansUltimateTelemetrySource source = new(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame frame));
        Assert.Equal("DKR Engineering #3:ELMS26", frame.Session.Car);
        Assert.Equal("Oreca 07", frame.Session.CarType);
        Assert.Equal("ELMS 2026", frame.Session.CarChampionship);
        // Scoring states no class here, so the telemetry block's class byte fills it.
        Assert.Equal("LMP2_ELMS", frame.Session.CarClass);
        Assert.Equal(0.55f, frame.Car.ThrottleApplied);
        Assert.Equal(0.15f, frame.Car.BrakeApplied);
    }

    [Fact]
    public void Lmu_source_names_the_innovative_class_from_its_class_byte()
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteBool(buffer, LmuBinary.ScoringStart + 115, true);
        buffer[LmuBinary.PlayerIndexOffset] = 0;
        WriteBool(buffer, LmuBinary.PlayerHasVehicleOffset, true);
        buffer[LmuBinary.TelemetryInfoBase + 826] = 0x07; // IP_VehicleClass::Innovative, new in LMU 1.5

        using LeMansUltimateTelemetrySource source = new(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame frame));
        Assert.Equal("Innovative", frame.Session.CarClass);
    }

    [Fact]
    public void Lmu_mapper_never_shows_the_last_sessions_dents_but_shows_this_sessions_at_once()
    {
        LmuTelemetryMapper mapper = new();
        byte[] oldDents = [0, 0, 0, 0, 0, 2, 0, 0];
        int[] undamaged = [0, 0, 0, 0, 0, 0, 0, 0];
        LmuParsedFrame Frame(int session, double time, byte[] dents, double impactTime, bool partsOff = false)
        {
            LmuParsedFrame frame = CreateInCarParsedFrame(lapNumber: 1, elapsedTime: time, lapStartElapsedTime: 0, sessionTime: time);
            return frame with
            {
                ScoringInfo = frame.ScoringInfo with { Session = session },
                Telemetry = (frame.Telemetry ?? new LmuVehicleTelemetry()) with
                {
                    DentSeverity = dents,
                    LastImpactElapsedTime = impactTime,
                    DetachedParts = partsOff,
                },
            };
        }

        // Practice: an impact at 900 s dents the rear and takes a part off.
        DamageState practice = Assert.IsType<DamageState>(mapper.Map(Frame(1, 950, oldDents, 900, partsOff: true)).Damage);
        Assert.Equal(oldDents.Select(dent => (int)dent), practice.Dents);
        Assert.True(practice.DetachedParts);

        // The race starts and LMU still reports practice's damage and impact: an undamaged car.
        DamageState carried = Assert.IsType<DamageState>(mapper.Map(Frame(10, 5, oldDents, 900, partsOff: true)).Damage);
        Assert.Equal(undamaged, carried.Dents);
        Assert.False(carried.DetachedParts);
        Assert.Null(carried.LastImpactSessionTime);

        // A touch in the race dents the front left: that shows, the rear practice left does not.
        DamageState race = Assert.IsType<DamageState>(mapper.Map(Frame(10, 40, [1, 0, 0, 0, 0, 2, 0, 0], 38, partsOff: true)).Damage);
        Assert.Equal([1, 0, 0, 0, 0, 0, 0, 0], race.Dents);
        Assert.False(race.DetachedParts);
        Assert.Equal(38, race.LastImpactSessionTime);

        // Once the game clears the old rear dent, a new one there shows.
        mapper.Map(Frame(10, 60, [1, 0, 0, 0, 0, 0, 0, 0], 38));
        Assert.Equal([1, 0, 0, 0, 0, 1, 0, 0], mapper.Map(Frame(10, 80, [1, 0, 0, 0, 0, 1, 0, 0], 79)).Damage?.Dents);

        // Sprint starts after the change: an impact later than the clock, or dents with no impact, are old.
        LmuTelemetryMapper started = new();
        Assert.Equal(undamaged, started.Map(Frame(10, 5, oldDents, 900)).Damage?.Dents);
        Assert.Equal(undamaged, new LmuTelemetryMapper().Map(Frame(10, 5, oldDents, 0)).Damage?.Dents);
        Assert.Equal([1, 0, 0, 0, 0, 0, 0, 0], started.Map(Frame(10, 40, [1, 0, 0, 0, 0, 2, 0, 0], 38)).Damage?.Dents);
        // ...but damage from an impact this session is this session's.
        Assert.Equal(oldDents.Select(dent => (int)dent), new LmuTelemetryMapper().Map(Frame(10, 950, oldDents, 900)).Damage?.Dents);
    }

    [Fact]
    public void Lmu_mapper_keeps_the_car_model_when_the_driver_steps_out_to_the_garage_screen()
    {
        LmuTelemetryMapper mapper = new();
        LmuParsedFrame inCar = CreateInCarParsedFrame(lapNumber: 3) with
        {
            Telemetry = new LmuVehicleTelemetry
            {
                VehicleName = "BMW M Team WRT 2026 #15:LM",
                VehicleModel = "BMW M Hybrid V8",
                VehicleChampionship = LmuVehicleChampionship.Wec2026,
            },
        };
        LmuParsedFrame garage = new()
        {
            ScoringInfo = inCar.ScoringInfo with { InRealtime = false },
            PlayerHasVehicle = true,
            PlayerIndex = 2,
            PlayerVehicle = new LmuVehicleScoring { VehicleName = "BMW M Team WRT 2026 #15:LM", VehicleClass = "Hyper" },
        };

        mapper.Map(inCar);
        TelemetryFrame frame = mapper.Map(garage);

        Assert.False(frame.Session.InCar);
        Assert.Equal("BMW M Hybrid V8", frame.Session.CarType);
        Assert.Equal("WEC 2026", frame.Session.CarChampionship);
    }

    [Fact]
    public void Lmu_source_lets_go_once_the_game_stops_writing_its_shared_memory()
    {
        byte[] buffer = EmptyLmuBuffer();
        InMemoryLmuSnapshotProvider provider = new(buffer);
        DateTimeOffset now = DateTimeOffset.UnixEpoch;
        using LeMansUltimateTelemetrySource source = new(provider, clock: () => now);
        source.Connect();
        Assert.True(source.TryRead(out _));
        DateTimeOffset? lastFrameAt = source.Status.LastFrameAt;

        // The game quit, but its mapping lingers with the last frame in it: no new frame, and
        // LastFrameAt holds still so the freshness check can call the link stale.
        now += TimeSpan.FromSeconds(1);
        Assert.False(source.TryRead(out _));
        Assert.Equal(lastFrameAt, source.Status.LastFrameAt);

        now += LeMansUltimateTelemetrySource.StoppedWritingAfter;
        Assert.False(source.TryRead(out _));
        Assert.Equal(TelemetryConnectionState.WaitingForGame, source.Status.State);
        Assert.False(provider.IsOpen);

        // Reopening the still-frozen mapping does not pretend the game is back.
        source.Connect();
        Assert.Equal(TelemetryConnectionState.WaitingForGame, source.Status.State);

        // The game writes again.
        WriteInt32(buffer, LmuBinary.ScoringStart + 64, 10);
        source.Connect();
        Assert.Equal(TelemetryConnectionState.Connected, source.Status.State);
        Assert.True(source.TryRead(out _));
    }

    [Fact]
    public void Lmu_source_dispose_is_terminal()
    {
        using LeMansUltimateTelemetrySource source = new LeMansUltimateTelemetrySource(new InMemoryLmuSnapshotProvider(EmptyLmuBuffer()));
        source.Connect();
        source.Dispose();

        Assert.Equal(Sprint.Desktop.Api.Telemetry.TelemetryConnectionState.Disconnected, source.Status.State);
        Assert.Throws<ObjectDisposedException>(() => source.Connect());
        Assert.Throws<ObjectDisposedException>(() => source.TryRead(out _));
    }

    [Fact]
    public void Lmu_parser_returns_session_only_when_player_is_not_realtime()
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteString(buffer, LmuBinary.ScoringStart, 64, "Fuji");
        WriteInt32(buffer, LmuBinary.ScoringStart + 64, 10);
        WriteDouble(buffer, LmuBinary.ScoringStart + 68, 123.5);
        WriteInt32(buffer, LmuBinary.ScoringStart + 84, 31);
        WriteDouble(buffer, LmuBinary.ScoringStart + 88, 4563.2);
        WriteInt32(buffer, LmuBinary.ScoringStart + 104, 42);
        WriteBool(buffer, LmuBinary.ScoringStart + 115, false);
        buffer[LmuBinary.PlayerIndexOffset] = 3;
        WriteBool(buffer, LmuBinary.PlayerHasVehicleOffset, true);

        LmuParsedFrame parsed = LmuParser.Parse(buffer);

        Assert.Equal("Fuji", parsed.ScoringInfo.TrackName);
        Assert.Equal(10, parsed.ScoringInfo.Session);
        Assert.Equal(123.5, parsed.ScoringInfo.CurrentElapsedTime);
        Assert.Equal(31, parsed.ScoringInfo.MaxLaps);
        Assert.Equal(4563.2, parsed.ScoringInfo.LapDistance);
        Assert.Equal(42, parsed.ScoringInfo.NumVehicles);
        Assert.Equal(3, parsed.PlayerIndex);
        Assert.True(parsed.PlayerHasVehicle);
        Assert.False(parsed.PlayerInCar);
        Assert.Null(parsed.Telemetry);
        Assert.Null(parsed.Scoring);
    }

    [Fact]
    public void Lmu_parser_decodes_player_telemetry_and_scoring_when_realtime()
    {
        byte[] buffer = EmptyLmuBuffer();
        int scoringInfo = LmuBinary.ScoringStart;
        WriteString(buffer, scoringInfo, 64, "Spa");
        WriteInt32(buffer, scoringInfo + 64, 10);
        WriteDouble(buffer, scoringInfo + 68, 200.0);
        WriteDouble(buffer, scoringInfo + 88, 7004.0);
        WriteInt32(buffer, scoringInfo + 104, 30);
        WriteBool(buffer, scoringInfo + 115, true);

        buffer[LmuBinary.PlayerIndexOffset] = 2;
        WriteBool(buffer, LmuBinary.PlayerHasVehicleOffset, true);

        int telemetry = LmuBinary.TelemetryInfoBase + 2 * LmuBinary.VehicleTelemetrySize;
        WriteDouble(buffer, telemetry + 12, 200.5);
        WriteInt32(buffer, telemetry + 20, 7);
        WriteDouble(buffer, telemetry + 24, 188.0);
        WriteString(buffer, telemetry + 32, 64, "Peugeot 9X8");
        WriteDouble(buffer, telemetry + 160, 1.0);
        WriteDouble(buffer, telemetry + 168, 2.0);
        WriteDouble(buffer, telemetry + 176, 3.0);
        WriteDouble(buffer, telemetry + 184, 4.0);
        WriteDouble(buffer, telemetry + 192, 5.0);
        WriteDouble(buffer, telemetry + 200, 6.0);
        WriteInt32(buffer, telemetry + 352, 5);
        WriteDouble(buffer, telemetry + 356, 6500.0);
        WriteDouble(buffer, telemetry + 364, 87.5);
        WriteDouble(buffer, telemetry + 372, 104.25);
        WriteDouble(buffer, telemetry + 388, 0.9);
        WriteDouble(buffer, telemetry + 396, 0.4);
        WriteDouble(buffer, telemetry + 404, -0.3);
        WriteDouble(buffer, telemetry + 412, 0.2);
        WriteDouble(buffer, telemetry + 524, 42.5);
        WriteDouble(buffer, telemetry + 532, 8000.0);
        WriteInt32(buffer, telemetry + 600, 1);
        WriteString(buffer, telemetry + 620, 18, "Medium");
        WriteString(buffer, telemetry + 638, 18, "Soft");
        WriteDouble(buffer, telemetry + 664, 0.58);
        WriteBool(buffer, telemetry + 746, true);
        WriteBool(buffer, telemetry + 747, true);
        buffer[telemetry + 750] = 4;
        buffer[telemetry + 751] = 12;
        buffer[telemetry + 756] = 7;
        buffer[telemetry + 757] = 12;
        buffer[telemetry + 758] = 3;
        buffer[telemetry + 759] = 8;
        buffer[telemetry + 767] = 2;
        BitConverter.TryWriteBytes(buffer.AsSpan(768, sizeof(float)), 25.0f);
        BitConverter.TryWriteBytes(buffer.AsSpan(772, sizeof(float)), 72.5f);
        BitConverter.TryWriteBytes(buffer.AsSpan(776, sizeof(float)), 62.0f);
        BitConverter.TryWriteBytes(buffer.AsSpan(780, sizeof(float)), 1.2f);
        BitConverter.TryWriteBytes(buffer.AsSpan(784, sizeof(float)), 0.9f);

        int wheel = telemetry + 848;
        WriteDouble(buffer, wheel + 120, 190.0);
        WriteDouble(buffer, wheel + 128, 363.15);
        WriteDouble(buffer, wheel + 136, 365.15);
        WriteDouble(buffer, wheel + 144, 367.15);
        WriteDouble(buffer, wheel + 152, 0.12);
        WriteDouble(buffer, wheel + 204, 360.15);

        int wheel4 = telemetry + 848 + 3 * 260;
        WriteDouble(buffer, wheel4 + 120, 193.0);
        // The corner channels, at the offsets TelemWheelV01 walks to under pack(4).
        WriteDouble(buffer, wheel4 + 0, 0.031);
        WriteDouble(buffer, wheel4 + 8, 0.045);
        WriteDouble(buffer, wheel4 + 24, 612.0);
        WriteDouble(buffer, wheel4 + 40, 180.5);
        WriteDouble(buffer, wheel4 + 48, 1.5);
        WriteDouble(buffer, wheel4 + 56, 9.25);
        WriteDouble(buffer, wheel4 + 64, -2.0);
        WriteDouble(buffer, wheel4 + 72, 60.0);
        WriteDouble(buffer, wheel4 + 80, -0.035);
        WriteDouble(buffer, wheel4 + 88, -3100.0);
        WriteDouble(buffer, wheel4 + 96, 2800.0);
        WriteDouble(buffer, wheel4 + 104, 5100.0);
        WriteDouble(buffer, wheel4 + 112, 0.3);
        buffer[wheel4 + 176] = 5;
        WriteBool(buffer, wheel4 + 178, true);
        buffer[wheel4 + 179] = 35;

        int vehicleScoring = LmuBinary.VehicleScoringBase + 2 * LmuBinary.VehicleScoringSize;
        buffer[vehicleScoring + 103] = unchecked((byte)1);
        WriteDouble(buffer, vehicleScoring + 104, 7004.0);
        WriteDouble(buffer, vehicleScoring + 144, 91.234);
        WriteDouble(buffer, vehicleScoring + 152, 30.100);
        WriteDouble(buffer, vehicleScoring + 160, 61.500);
        WriteDouble(buffer, vehicleScoring + 168, 92.345);
        buffer[vehicleScoring + 199] = 4;
        buffer[vehicleScoring + 457] = 3;
        WriteDouble(buffer, vehicleScoring + 464, 12.25);
        WriteBool(buffer, vehicleScoring + 505, true);
        buffer[vehicleScoring + 506] = 2;
        WriteBool(buffer, vehicleScoring + 507, true);
        WriteBool(buffer, vehicleScoring + 579, true);

        LmuParsedFrame parsed = LmuParser.Parse(buffer);

        Assert.True(parsed.PlayerInCar);
        Assert.Equal("Peugeot 9X8", parsed.Telemetry!.VehicleName);
        Assert.Equal(7, parsed.Telemetry.LapNumber);
        Assert.Equal(1.0, parsed.Telemetry.Position.X);
        Assert.Equal(4.0, parsed.Telemetry.LocalVelocity.X);
        Assert.Equal(5, parsed.Telemetry.Gear);
        Assert.Equal(6500.0, parsed.Telemetry.EngineRpm);
        Assert.Equal(87.5, parsed.Telemetry.EngineWaterTemp);
        Assert.Equal(104.25, parsed.Telemetry.EngineOilTemp);
        Assert.Equal(0.9, parsed.Telemetry.UnfilteredThrottle);
        Assert.Equal(0.4, parsed.Telemetry.UnfilteredBrake);
        Assert.Equal(-0.3, parsed.Telemetry.UnfilteredSteering);
        Assert.Equal(0.2, parsed.Telemetry.UnfilteredClutch);
        Assert.Equal(42.5, parsed.Telemetry.FuelLiters);
        Assert.Equal(4, parsed.Scoring!.Place);
        Assert.Equal(7004.0, parsed.Scoring.LapDistance);
        Assert.Equal(12.25, parsed.Scoring.TimeIntoLap);
        Assert.Equal(2, parsed.Scoring.CountLapFlag);
        Assert.Equal(4, parsed.Telemetry.Wheels.Count);
        Assert.Equal(190.0, parsed.Telemetry.Wheels[0].PressureKPa);
        Assert.Equal(193.0, parsed.Telemetry.Wheels[3].PressureKPa);
        LmuWheel rearRight = parsed.Telemetry.Wheels[3];
        Assert.Equal(0.031, rearRight.SuspensionDeflectionMeters);
        Assert.Equal(0.045, rearRight.RideHeightMeters);
        Assert.Equal(612.0, rearRight.BrakeTempCelsius);
        Assert.Equal(180.5, rearRight.RotationRadiansPerSecond);
        Assert.Equal(1.5, rearRight.LateralPatchVelocity);
        Assert.Equal(9.25, rearRight.LongitudinalPatchVelocity);
        Assert.Equal(-2.0, rearRight.LateralGroundVelocity);
        Assert.Equal(60.0, rearRight.LongitudinalGroundVelocity);
        Assert.Equal(-0.035, rearRight.CamberRadians);
        Assert.Equal(-3100.0, rearRight.LateralForceNewtons);
        Assert.Equal(2800.0, rearRight.LongitudinalForceNewtons);
        Assert.Equal(5100.0, rearRight.LoadNewtons);
        Assert.Equal(0.3, rearRight.GripFraction);
        Assert.Equal(5, rearRight.SurfaceType);
        Assert.False(rearRight.Flat);
        Assert.True(rearRight.Detached);
        Assert.Equal(35, rearRight.RadiusCentimeters);
        Assert.Equal(193.0, rearRight.PressureKPa);
        Assert.True(parsed.Scoring.DrsState);
    }

    [Fact]
    public void Lmu_mapper_emits_session_only_frame_when_not_in_car()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper(() => new DateTimeOffset(2026, 6, 30, 12, 0, 0, TimeSpan.Zero));
        LmuParsedFrame parsed = new LmuParsedFrame
        {
            ScoringInfo = new LmuScoringInfo
            {
                TrackName = "Fuji",
                Session = 10,
                CurrentElapsedTime = 123.5,
                MaxLaps = 31,
                InRealtime = false
            },
            PlayerHasVehicle = true,
            PlayerIndex = 3
        };

        TelemetryFrame frame = mapper.Map(parsed);

        Assert.Equal(new DateTimeOffset(2026, 6, 30, 12, 0, 0, TimeSpan.Zero), frame.Timestamp);
        Assert.Equal("LeMansUltimate", frame.Session.Game);
        Assert.Equal("Fuji", frame.Session.Track);
        Assert.Equal(SessionType.Race, frame.Session.SessionType);
        Assert.Equal(123.5, frame.Session.SessionTime);
        Assert.Equal(31, frame.Session.MaxLaps);
        Assert.False(frame.Session.InCar);
    }

    [Fact]
    public void Lmu_mapper_maps_core_car_lap_tyre_race_and_energy_fields()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper(() => new DateTimeOffset(2026, 6, 30, 12, 0, 0, TimeSpan.Zero));
        LmuParsedFrame parsed = new LmuParsedFrame
        {
            ScoringInfo = new LmuScoringInfo
            {
                TrackName = "Spa",
                Session = 10,
                CurrentElapsedTime = 200.0,
                MaxLaps = 44,
                LapDistance = 7004.0,
                NumVehicles = 30,
                GamePhase = 6,
                InRealtime = true
            },
            PlayerHasVehicle = true,
            PlayerIndex = 2,
            Telemetry = new LmuVehicleTelemetry
            {
                VehicleName = "Peugeot 9X8",
                LapNumber = 7,
                ElapsedTime = 200.5,
                LapStartElapsedTime = 188.0,
                LocalVelocity = new LmuVector3(3, 4, 0),
                Gear = 5,
                EngineRpm = 6500,
                EngineMaxRpm = 8000,
                UnfilteredThrottle = 0.9,
                UnfilteredBrake = 0.4,
                UnfilteredClutch = 0.2,
                UnfilteredSteering = -0.3,
                FilteredThrottle = 0.75,
                FilteredBrake = 0.25,
                FilteredClutch = 0.1,
                FilteredSteering = -0.2,
                FuelLiters = 42.5,
                Position = new LmuVector3(1, 2, 3),
                CurrentSectorRaw = 1,
                FrontCompoundName = "Medium",
                RearCompoundName = "Soft",
                RearBrakeBias = 0.58,
                TractionControlActive = true,
                TractionControl = 4,
                TractionControlMax = 12,
                Abs = 7,
                AbsMax = 12,
                MotorMap = 3,
                MotorMapMax = 8,
                TrackLimitSteps = 2,
                VirtualEnergy = 62,
                StateOfCharge = 72.5f,
                RegenPower = 25,
                GapAhead = 1.2f,
                GapBehind = 0.9f,
                Wheels =
                [
                    new LmuWheel
                    {
                        TempLeftKelvin = 363.15, TempCentreKelvin = 365.15, TempRightKelvin = 367.15, CarcassTempKelvin = 360.15, PressureKPa = 190, WearFraction = .12,
                        RotationRadiansPerSecond = 2.5, LongitudinalPatchVelocity = -61.0, GripFraction = 0.75, LoadNewtons = 4200,
                        SurfaceType = 4, Flat = true, RadiusCentimeters = 34
                    },
                    new LmuWheel { TempLeftKelvin = 363.15, TempCentreKelvin = 365.15, TempRightKelvin = 367.15, CarcassTempKelvin = 360.15, PressureKPa = 191, WearFraction = .13 },
                    new LmuWheel { TempLeftKelvin = 363.15, TempCentreKelvin = 365.15, TempRightKelvin = 367.15, CarcassTempKelvin = 360.15, PressureKPa = 192, WearFraction = .14 },
                    new LmuWheel { TempLeftKelvin = 363.15, TempCentreKelvin = 365.15, TempRightKelvin = 367.15, CarcassTempKelvin = 360.15, PressureKPa = 193, WearFraction = .15 }
                ]
            },
            Scoring = new LmuVehicleScoring
            {
                BestLapTime = 91.234,
                LastLapTime = 92.345,
                Place = 4,
                LapDistance = 3502.0,
                TimeIntoLap = 12.25,
                CountLapFlag = 2,
                UnderYellow = true,
                DrsState = true,
                PitStops = 1,
                Penalties = 2
            }
        };

        TelemetryFrame frame = mapper.Map(parsed);

        Assert.True(frame.Session.InCar);
        Assert.Equal("Spa", frame.Session.Track);
        Assert.Equal("Peugeot 9X8", frame.Session.Car);
        Assert.Equal(5.0f, frame.Car.SpeedMetersPerSecond);
        Assert.Equal(5, frame.Car.Gear);
        Assert.Equal(6500, frame.Car.Rpm);
        Assert.Equal(0.9f, frame.Car.Throttle);
        Assert.Equal(0.4f, frame.Car.Brake);
        Assert.Equal(0.2f, frame.Car.Clutch);
        Assert.Equal(-0.3f, frame.Car.Steering);
        Assert.Equal(42.5f, frame.Car.FuelLiters);
        Assert.Equal(7, frame.Lap.CurrentLap);
        Assert.Equal(12.5, frame.Lap.CurrentLapTime);
        // Scoring's 3502 m, carried forward the 0.5 s telemetry is ahead of it at 5 m/s.
        Assert.Equal(3504.5f / 7004f, frame.Lap.TrackPosition, precision: 5);
        Assert.True(frame.Flags.Yellow);
        Assert.True(frame.Flags.SafetyCar);
        Assert.Equal(4, frame.Race.Position);
        Assert.Equal(30, frame.Race.TotalPositions);
        Assert.Equal(62, frame.Energy.VirtualEnergy);
        Assert.Equal(0.725f, frame.Energy.StateOfCharge, precision: 3);
        Assert.Equal(2, frame.Penalties.Incidents);
        // The front left's inner shoulder is mTemperature's right reading (94 °C, not the left's 90).
        Assert.Equal(94, frame.Tires[0].TempInnerCelsius, precision: 1);
        Assert.Equal(12, frame.Tires[0].WearPercent, precision: 1);
        Assert.Equal("Medium", frame.Tires[0].Compound);
        Assert.Equal("Soft", frame.Tires[2].Compound);
        // A locked front-left: barely turning while the patch slides 61 m/s backwards, beached in gravel.
        Assert.Equal(2.5f, frame.Tires[0].RotationRadiansPerSecond);
        Assert.Equal(-61f, frame.Tires[0].LongitudinalPatchVelocity);
        Assert.Equal(0.75f, frame.Tires[0].PatchSlidingFraction);
        Assert.Equal(4200f, frame.Tires[0].LoadNewtons);
        Assert.Equal(TireSurface.Gravel, frame.Tires[0].Surface);
        Assert.True(frame.Tires[0].Flat);
        Assert.Equal(0.34f, frame.Tires[0].RadiusMeters, precision: 3);
        Assert.Equal(TireSurface.Dry, frame.Tires[1].Surface);
        // Surface is the tread average (90/92/94 °C) and must be populated: consumers
        // that read it were previously getting 0 and falling back to the carcass value.
        Assert.Equal(92, frame.Tires[0].TempSurfaceCelsius, precision: 1);
        Assert.Equal(87, frame.Tires[0].TempCoreCelsius, precision: 1);
    }

    [Fact]
    public void Lmu_mapper_keeps_scorings_lap_distance_when_telemetry_is_too_far_ahead_to_carry_it()
    {
        LmuTelemetryMapper mapper = new(() => DateTimeOffset.UnixEpoch);
        LmuParsedFrame parsed = CreateInCarParsedFrame(lapNumber: 7, elapsedTime: 202.0, sessionTime: 200.0);

        TelemetryFrame frame = mapper.Map(parsed with { Telemetry = parsed.Telemetry! with { LocalVelocity = new LmuVector3(50, 0, 0) } });

        Assert.Equal(.5f, frame.Lap.TrackPosition);
    }

    [Fact]
    public void Lmu_mapper_reads_the_tread_from_the_cars_side_on_each_corner()
    {
        LmuTelemetryMapper mapper = new(() => DateTimeOffset.UnixEpoch);
        LmuParsedFrame parsed = CreateInCarParsedFrame(lapNumber: 7);
        // mTemperature is left/centre/right across the tyre: 80 / 90 / 100 °C on every wheel.
        LmuWheel wheel = new() { TempLeftKelvin = 353.15, TempCentreKelvin = 363.15, TempRightKelvin = 373.15 };

        TelemetryFrame frame = mapper.Map(parsed with
        {
            Telemetry = parsed.Telemetry! with { Wheels = [wheel, wheel, wheel, wheel] },
        });

        // A left wheel's inner shoulder is its right side, a right wheel's its left side.
        Assert.Equal<(float, float, float)>(
            [(100, 90, 80), (80, 90, 100), (100, 90, 80), (80, 90, 100)],
            frame.Tires.Select(tire => (MathF.Round(tire.TempInnerCelsius), MathF.Round(tire.TempMiddleCelsius), MathF.Round(tire.TempOuterCelsius))));
    }

    [Fact]
    public void Lmu_mapper_remembers_whether_the_finished_lap_counted()
    {
        LmuTelemetryMapper mapper = new(() => DateTimeOffset.UnixEpoch);
        LmuParsedFrame lap3 = CreateInCarParsedFrame(lapNumber: 3);
        LmuParsedFrame lap4 = CreateInCarParsedFrame(lapNumber: 4);
        LmuParsedFrame Invalidated(LmuParsedFrame frame) => frame with { Telemetry = frame.Telemetry! with { LapInvalidated = true } };

        TelemetryFrame clean = mapper.Map(lap3);
        TelemetryFrame offTrack = mapper.Map(Invalidated(lap3));
        // The crossing frame describes lap 4 (valid again); lap 3 was invalidated before the line.
        TelemetryFrame crossed = mapper.Map(lap4);
        TelemetryFrame nextLap = mapper.Map(CreateInCarParsedFrame(lapNumber: 5));

        Assert.Equal((true, true), (clean.Lap.IsValid, clean.Lap.LastLapValid));
        Assert.Equal((false, true), (offTrack.Lap.IsValid, offTrack.Lap.LastLapValid));
        Assert.Equal((true, false), (crossed.Lap.IsValid, crossed.Lap.LastLapValid));
        Assert.True(nextLap.Lap.LastLapValid);
    }

    [Fact]
    public void Lmu_mapper_holds_a_breach_under_review_until_the_game_forgives_it_or_hands_out_track_limit_steps()
    {
        LmuTelemetryMapper mapper = new(() => DateTimeOffset.UnixEpoch);
        // As LMU reviews a breach: the count flag drops to 1 at once; track-limit steps follow a
        // verdict that the lap is lost.
        TelemetryFrame At(int lap, double elapsed, byte countLapFlag = 2, byte steps = 0, bool inPits = false, bool invalidated = false)
        {
            LmuParsedFrame frame = CreateInCarParsedFrame(lapNumber: lap);
            return mapper.Map(frame with
            {
                Scoring = frame.Scoring! with { CountLapFlag = countLapFlag, InPits = inPits },
                Telemetry = frame.Telemetry! with { ElapsedTime = elapsed, TrackLimitSteps = steps, LapInvalidated = invalidated },
            });
        }

        (bool Valid, bool Review) Read(TelemetryFrame frame) => (frame.Lap.IsValid, frame.Lap.IsUnderReview);

        Assert.Equal((true, false), Read(At(3, 100)));
        Assert.Equal((false, true), Read(At(3, 101, countLapFlag: 1)));
        Assert.Equal((true, false), Read(At(3, 103)));
        Assert.Equal((false, true), Read(At(3, 110, countLapFlag: 1)));
        Assert.Equal((false, true), Read(At(3, 113, countLapFlag: 1)));
        Assert.Equal((false, false), Read(At(3, 113.5, countLapFlag: 1, steps: 2)));
        Assert.Equal((false, false), Read(At(3, 120, countLapFlag: 1, steps: 2)));
        // A lap that starts uncounted, after a breach late in the one before, was never reviewed.
        Assert.Equal((false, false), Read(At(4, 125, countLapFlag: 1, steps: 2)));
        // A review without a verdict ends lost after twelve seconds.
        Assert.Equal((true, false), Read(At(5, 200, steps: 2)));
        Assert.Equal((false, true), Read(At(5, 201, countLapFlag: 1, steps: 2)));
        Assert.Equal((false, true), Read(At(5, 212.9, countLapFlag: 1, steps: 2)));
        Assert.Equal((false, false), Read(At(5, 213, countLapFlag: 1, steps: 2)));
        // No review: the flag dropping at pit entry, LMU invalidating the lap outright, and the lap
        // before's flag still showing in the new lap's first scoring tick.
        At(6, 300, steps: 2);
        Assert.Equal((false, false), Read(At(6, 310, countLapFlag: 1, steps: 2, inPits: true)));
        At(7, 400, steps: 2);
        Assert.Equal((false, false), Read(At(7, 410, steps: 2, invalidated: true)));
        At(8, 500, steps: 2);
        Assert.Equal((false, false), Read(At(8, 500.1, countLapFlag: 1, steps: 2)));
        Assert.Equal((false, false), Read(At(8, 510, countLapFlag: 1, steps: 2)));
    }

    [Fact]
    public void Lmu_mapper_carries_a_review_open_at_the_line_into_the_next_lap_and_settles_the_finished_one_by_its_verdict()
    {
        LmuTelemetryMapper mapper = new(() => DateTimeOffset.UnixEpoch);
        TelemetryFrame At(int lap, double elapsed, byte countLapFlag = 2, byte steps = 0)
        {
            LmuParsedFrame frame = CreateInCarParsedFrame(lapNumber: lap);
            return mapper.Map(frame with
            {
                Scoring = frame.Scoring! with { CountLapFlag = countLapFlag },
                Telemetry = frame.Telemetry! with { ElapsedTime = elapsed, TrackLimitSteps = steps },
            });
        }

        (bool Review, bool LastLapValid) Read(TelemetryFrame frame) => (frame.Lap.IsUnderReview, frame.Lap.LastLapValid);

        // Forgiven after the line: the next lap starts uncounted, then counts, and so does the lap before.
        At(3, 100);
        At(3, 195, countLapFlag: 1);
        Assert.Equal((true, false), Read(At(4, 197, countLapFlag: 1)));
        Assert.Equal((true, false), Read(At(4, 199, countLapFlag: 1)));
        Assert.Equal((false, true), Read(At(4, 200)));
        Assert.Equal((false, true), Read(At(4, 230)));
        // Lost after the line: steps go up, both laps stay uncounted.
        At(5, 300, countLapFlag: 1, steps: 0);
        Assert.Equal((false, true), Read(At(5, 310)));
        At(5, 395, countLapFlag: 1);
        Assert.Equal((true, false), Read(At(6, 397, countLapFlag: 1)));
        Assert.Equal((false, false), Read(At(6, 398, countLapFlag: 1, steps: 2)));
        Assert.Equal((false, false), Read(At(6, 420, countLapFlag: 1, steps: 2)));
        // No verdict: twelve seconds from the breach and the finished lap is lost.
        At(7, 500, steps: 2);
        At(7, 595, countLapFlag: 1, steps: 2);
        Assert.Equal((true, false), Read(At(8, 606.9, countLapFlag: 1, steps: 2)));
        Assert.Equal((false, false), Read(At(8, 607, countLapFlag: 1, steps: 2)));
        Assert.Equal((false, false), Read(At(8, 620, steps: 2)));
    }

    [Fact]
    public void Lmu_source_reads_the_hybrid_lights_lift_cue_strategy_and_track_limit_budget()
    {
        byte[] buffer = InCarBuffer(playerIndex: 0);
        // ScoringInfoV01 under pack(4): mTrackLimitsStepsPerPenalty@351, after mCloudCoverage@350.
        buffer[LmuBinary.ScoringStart + 351] = 4;
        int telemetry = LmuBinary.TelemetryInfoBase;
        // TelemInfoV01 under pack(4), the walk that lands the struct on 1888 bytes:
        // mScheduledStops@540, mHeadlights@543, mEngineTorque@592, mTurboBoostPressure@672,
        // the electric boost motor's torque, rpm, temperature and water temperature @712..736,
        // its state@744, mLapInvalidated@745, mABSActive@746, mWiperState@749,
        // mLiftAndCoastProgress@766, mTrackLimitsSteps@767.
        buffer[telemetry + 540] = 2;
        WriteBool(buffer, telemetry + 543, true);
        WriteDouble(buffer, telemetry + 592, 612.5);
        WriteDouble(buffer, telemetry + 672, 1.75);
        WriteDouble(buffer, telemetry + 712, 200.0);
        WriteDouble(buffer, telemetry + 720, 6000.0);
        WriteDouble(buffer, telemetry + 728, 71.5);
        WriteDouble(buffer, telemetry + 736, 48.25);
        buffer[telemetry + 744] = 2;
        WriteBool(buffer, telemetry + 745, true);
        WriteBool(buffer, telemetry + 746, true);
        buffer[telemetry + 749] = 1;
        buffer[telemetry + 766] = 230;
        buffer[telemetry + 767] = 3;
        // TelemWheelV01: mOptimalTemp, a float, @236 after mTireInnerLayerTemperature[3]@212.
        // Front left in Kelvin; front right as if it were °C, which is no tyre temperature in Kelvin.
        WriteSingle(buffer, telemetry + 848 + 236, 358.15f);
        WriteSingle(buffer, telemetry + 848 + 260 + 236, 90f);
        // mCountLapFlag@506: scoring counts the lap and its time.
        buffer[LmuBinary.VehicleScoringBase + 506] = 2;
        using LeMansUltimateTelemetrySource source = new(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame frame));

        Assert.Equal(2, frame.Penalties.ScheduledPitStops);
        Assert.True(frame.Car.Headlights);
        Assert.Equal(612.5f, frame.Car.EngineTorqueNewtonMeters);
        Assert.Equal(1.75f, frame.Car.TurboBoostPressure);
        Assert.Equal((byte)1, frame.Car.WiperState);
        // 200 Nm at 6000 rpm is 200 * 6000 * 2π / 60 W, 125.7 kW.
        Assert.Equal(ElectricMotorState.Propulsion, frame.Energy.MotorState);
        Assert.Equal(125.66f, frame.Energy.DeployPower, precision: 2);
        Assert.Equal(71.5f, frame.Energy.MotorTempCelsius);
        Assert.Equal(48.25f, frame.Energy.MotorWaterTempCelsius);
        Assert.Equal(230, frame.Energy.LiftAndCoastProgress);
        Assert.False(frame.Lap.IsValid, "invalidated by the game although scoring counts it");
        Assert.True(frame.Electronics.AbsActive);
        Assert.Equal((3, 4), (frame.Penalties.TrackLimitSteps, frame.Penalties.TrackLimitStepsPerPenalty));
        Assert.Equal(85, frame.Tires[0].OptimalTempCelsius, precision: 2);
        Assert.Equal(0, frame.Tires[1].OptimalTempCelsius);
    }

    [Fact]
    public void Lmu_mapper_reports_no_deploy_power_or_motor_readings_while_the_motor_does_not_propel()
    {
        LmuTelemetryMapper mapper = new(() => DateTimeOffset.UnixEpoch);
        LmuParsedFrame parsed = CreateInCarParsedFrame(lapNumber: 3);

        TelemetryFrame regenerating = mapper.Map(parsed with
        {
            Telemetry = parsed.Telemetry! with { ElectricMotorState = 3, ElectricMotorTorque = -150, ElectricMotorRpm = 5000, ElectricMotorTemperature = 60 },
        });
        TelemetryFrame noHybrid = mapper.Map(parsed);

        Assert.Equal((ElectricMotorState.Regeneration, 0f), (regenerating.Energy.MotorState, regenerating.Energy.DeployPower));
        Assert.Equal(78.54f, regenerating.Energy.RegenPower, precision: 2);
        Assert.Null(regenerating.Energy.MotorWaterTempCelsius);
        Assert.Equal(
            (ElectricMotorState.Unavailable, (float?)null, (float?)null),
            (noHybrid.Energy.MotorState, noHybrid.Energy.MotorTempCelsius, noHybrid.Car.TurboBoostPressure));
    }

    [Fact]
    public void Lmu_mapper_reports_absent_tyre_temperatures_as_zero_not_minus_273()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper(() => new DateTimeOffset(2026, 6, 30, 12, 0, 0, TimeSpan.Zero));
        LmuParsedFrame parsed = CreateInCarParsedFrame(lapNumber: 7);

        // Out of the car (or on a build that does not fill a channel) LMU reports 0 K.
        // Converting that blindly yields -273 °C, which reads as a real, very cold tyre.
        TelemetryFrame frame = mapper.Map(parsed with
        {
            Telemetry = parsed.Telemetry! with
            {
                Wheels = [new LmuWheel(), new LmuWheel(), new LmuWheel(), new LmuWheel()],
            },
        });

        TireState tire = frame.Tires[0];
        Assert.Equal(0, tire.TempInnerCelsius);
        Assert.Equal(0, tire.TempMiddleCelsius);
        Assert.Equal(0, tire.TempOuterCelsius);
        Assert.Equal(0, tire.TempSurfaceCelsius);
        Assert.Equal(0, tire.TempCoreCelsius);
    }

    [Fact]
    public void Lmu_mapper_averages_only_the_tread_sensors_that_report()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper(() => new DateTimeOffset(2026, 6, 30, 12, 0, 0, TimeSpan.Zero));
        LmuParsedFrame parsed = CreateInCarParsedFrame(lapNumber: 7);

        TelemetryFrame frame = mapper.Map(parsed with
        {
            Telemetry = parsed.Telemetry! with
            {
                // Middle sensor absent: the average must not be dragged toward zero.
                Wheels =
                [
                    new LmuWheel { TempLeftKelvin = 363.15, TempRightKelvin = 373.15 },
                    new LmuWheel(),
                    new LmuWheel(),
                    new LmuWheel(),
                ],
            },
        });

        Assert.Equal(95, frame.Tires[0].TempSurfaceCelsius, precision: 1);
    }

    [Fact]
    public void Lmu_mapper_requires_decoded_payload_when_player_is_realtime()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper(() => new DateTimeOffset(2026, 6, 30, 12, 0, 0, TimeSpan.Zero));
        LmuParsedFrame missingTelemetry = new LmuParsedFrame
        {
            ScoringInfo = new LmuScoringInfo { InRealtime = true },
            PlayerHasVehicle = true,
            PlayerIndex = 2,
            Scoring = new LmuVehicleScoring()
        };
        LmuParsedFrame missingScoring = new LmuParsedFrame
        {
            ScoringInfo = new LmuScoringInfo { InRealtime = true },
            PlayerHasVehicle = true,
            PlayerIndex = 2,
            Telemetry = new LmuVehicleTelemetry()
        };

        Assert.Throws<LmuDecodeException>(() => mapper.Map(missingTelemetry));
        Assert.Throws<LmuDecodeException>(() => mapper.Map(missingScoring));
    }

    [Fact]
    public void Lmu_mapper_uses_lower_lap_time_source_when_new_lap_starts()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper(() => new DateTimeOffset(2026, 6, 30, 12, 0, 0, TimeSpan.Zero));

        TelemetryFrame previousLap = mapper.Map(CreateInCarParsedFrame(
            lapNumber: 3,
            elapsedTime: 150.0,
            lapStartElapsedTime: 60.0,
            sessionTime: 150.0,
            scoringLapTime: 90.0));
        TelemetryFrame newLap = mapper.Map(CreateInCarParsedFrame(
            lapNumber: 4,
            elapsedTime: 151.5,
            lapStartElapsedTime: 150.0,
            sessionTime: 151.5,
            scoringLapTime: 1.25));

        Assert.Equal(90.0, previousLap.Lap.CurrentLapTime);
        Assert.Equal(1.25, newLap.Lap.CurrentLapTime);
    }

    [Fact]
    public void Lmu_mapper_tracks_rolling_fuel_per_lap_from_completed_laps()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper(() => new DateTimeOffset(2026, 6, 30, 12, 0, 0, TimeSpan.Zero));

        TelemetryFrame firstLap = mapper.Map(CreateInCarParsedFrame(lapNumber: 1, fuelLiters: 50.0));
        TelemetryFrame secondLap = mapper.Map(CreateInCarParsedFrame(lapNumber: 2, fuelLiters: 47.5));
        TelemetryFrame thirdLap = mapper.Map(CreateInCarParsedFrame(lapNumber: 3, fuelLiters: 44.0));

        Assert.Equal(0, firstLap.Car.FuelPerLapLiters);
        Assert.Equal(2.5f, secondLap.Car.FuelPerLapLiters);
        Assert.Equal(3.0f, thirdLap.Car.FuelPerLapLiters);
    }

    [Fact]
    public void Lmu_mapper_tracks_rolling_virtual_energy_per_lap_from_completed_laps()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper(() => new DateTimeOffset(2026, 6, 30, 12, 0, 0, TimeSpan.Zero));

        TelemetryFrame firstLap = mapper.Map(CreateInCarParsedFrame(lapNumber: 1, virtualEnergy: 80f));
        TelemetryFrame secondLap = mapper.Map(CreateInCarParsedFrame(lapNumber: 2, virtualEnergy: 76.5f));
        TelemetryFrame thirdLap = mapper.Map(CreateInCarParsedFrame(lapNumber: 3, virtualEnergy: 72.5f));

        Assert.Equal(0, firstLap.Energy.VirtualEnergyPerLap);
        Assert.Equal(3.5f, secondLap.Energy.VirtualEnergyPerLap, precision: 3);
        Assert.Equal(3.75f, thirdLap.Energy.VirtualEnergyPerLap, precision: 3);
    }

    [Fact]
    public void Lmu_mapper_starts_the_per_lap_figures_over_in_a_new_session_so_a_car_without_virtual_energy_burns_none()
    {
        LmuTelemetryMapper mapper = new LmuTelemetryMapper(() => new DateTimeOffset(2026, 6, 30, 12, 0, 0, TimeSpan.Zero));
        LmuParsedFrame Frame(int session, int lap, double fuel, float energy)
        {
            LmuParsedFrame frame = CreateInCarParsedFrame(lapNumber: lap, fuelLiters: fuel, virtualEnergy: energy);
            return frame with { ScoringInfo = frame.ScoringInfo with { Session = session } };
        }

        // A hybrid's practice: 4 L and 3.5% a lap.
        mapper.Map(Frame(1, 1, 50, 80f));
        TelemetryFrame hybrid = mapper.Map(Frame(1, 2, 46, 76.5f));
        Assert.Equal((4f, 3.5f), (hybrid.Car.FuelPerLapLiters, hybrid.Energy.VirtualEnergyPerLap));

        // The race in an LMP2, which has no virtual energy: nothing of the practice is left.
        TelemetryFrame lmp2 = mapper.Map(Frame(10, 1, 60, 0f));
        Assert.Equal((0f, 0f), (lmp2.Car.FuelPerLapLiters, lmp2.Energy.VirtualEnergyPerLap));
        TelemetryFrame lap2 = mapper.Map(Frame(10, 2, 57, 0f));
        Assert.Equal((3f, 0f), (lap2.Car.FuelPerLapLiters, lap2.Energy.VirtualEnergyPerLap));
    }

    [Fact]
    public void Lmu_parser_reads_the_orientation_rows_and_rotation_rate()
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteBool(buffer, LmuBinary.ScoringStart + 115, true);
        WriteBool(buffer, LmuBinary.PlayerHasVehicleOffset, true);
        int telemetry = LmuBinary.TelemetryInfoBase;
        WriteDouble(buffer, telemetry + 232, 0.1);
        WriteDouble(buffer, telemetry + 264, 0.2);
        WriteDouble(buffer, telemetry + 296, 0.3);
        WriteDouble(buffer, telemetry + 312, 0.4);

        LmuVehicleTelemetry parsed = LmuParser.Parse(buffer).Telemetry!;

        Assert.Equal(0.1, parsed.OrientationRowX.X);
        Assert.Equal(0.2, parsed.OrientationRowY.Y);
        Assert.Equal(0.3, parsed.OrientationRowZ.Z);
        Assert.Equal(0.4, parsed.LocalRotation.Y);
    }

    [Fact]
    public void Lmu_pose_points_the_car_where_lmu_says_it_drives()
    {
        // LMU is left-handed: +X left, +Z back. A car yawed to drive along LMU's +X (world = rows · local,
        // so the local forward (0, 0, -1) maps to (1, 0, 0)) and moving forward at 20 m/s.
        LmuTelemetryMapper mapper = new(() => DateTimeOffset.UnixEpoch);
        LmuParsedFrame parsed = CreateInCarParsedFrame(lapNumber: 3);
        LmuParsedFrame turned = parsed with
        {
            Telemetry = parsed.Telemetry! with
            {
                Position = new LmuVector3(100, 5, 50),
                OrientationRowX = new LmuVector3(0, 0, -1),
                OrientationRowY = new LmuVector3(0, 1, 0),
                OrientationRowZ = new LmuVector3(1, 0, 0),
                LocalVelocity = new LmuVector3(0, 0, -20),
                // Turning right: with LMU's component cross product, +Y spins forward toward its -X.
                LocalRotation = new LmuVector3(0, 0.5, 0),
            },
        };

        CarPose pose = mapper.Map(turned).Car.Pose!;
        System.Numerics.Quaternion q = new(pose.OrientationX, pose.OrientationY, pose.OrientationZ, pose.OrientationW);
        System.Numerics.Vector3 forward = System.Numerics.Vector3.Transform(-System.Numerics.Vector3.UnitZ, q);
        System.Numerics.Vector3 travel = System.Numerics.Vector3.Transform(new System.Numerics.Vector3(pose.VelocityX, pose.VelocityY, pose.VelocityZ), q);

        // Mirrored X: LMU's +X is the contract's -X, for the position and the heading alike.
        Assert.Equal(-100, pose.PositionX);
        Assert.Equal(-1, forward.X, precision: 4);
        Assert.Equal(0, forward.Z, precision: 4);
        Assert.Equal(-20, travel.X, precision: 3);
        Assert.Equal(-0.5f, pose.AngularVelocityY);
    }

    [Fact]
    public void Lmu_pose_is_absent_until_the_orientation_is_a_rotation()
    {
        LmuTelemetryMapper mapper = new(() => DateTimeOffset.UnixEpoch);

        TelemetryFrame frame = mapper.Map(CreateInCarParsedFrame(lapNumber: 3));

        Assert.Null(frame.Car.Pose);
    }

    [Fact]
    public void Lmu_source_reads_the_cockpit_settings_and_the_pit_state()
    {
        byte[] buffer = InCarBuffer(playerIndex: 0);
        int telemetry = LmuBinary.TelemetryInfoBase;
        // TelemInfoV01 under pack(4): mSpeedLimiter@604, then the LMU block mTC@750 … mRearAntiSwayMax@765,
        // the same walk that lands the struct on 1888 bytes.
        buffer[telemetry + 604] = 1;
        byte[] settings = [4, 12, 2, 6, 3, 8, 7, 12, 3, 8, 5, 10, 2, 9, 6, 9];
        settings.CopyTo(buffer, telemetry + 750);
        int scoring = LmuBinary.VehicleScoringBase;
        // VehicleScoringInfoV01: mInPits@198, mPitState@457.
        WriteBool(buffer, scoring + 198, true);
        buffer[scoring + 457] = 2;
        using LeMansUltimateTelemetrySource source = new(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame frame));

        ElectronicsState electronics = frame.Electronics;
        Assert.Equal((4, 12), (electronics.TractionControl, electronics.TractionControlMax));
        Assert.Equal((2, 6), (electronics.TractionControlSlip, electronics.TractionControlSlipMax));
        Assert.Equal((3, 8), (electronics.TractionControlCut, electronics.TractionControlCutMax));
        Assert.Equal((7, 12), (electronics.Abs, electronics.AbsMax));
        Assert.Equal((3, 8), (electronics.MotorMap, electronics.MotorMapMax));
        Assert.Equal((5, 10), (electronics.Migration, electronics.MigrationMax));
        Assert.Equal((2, 9), (electronics.FrontAntiRollBar, electronics.FrontAntiRollBarMax));
        Assert.Equal((6, 9), (electronics.RearAntiRollBar, electronics.RearAntiRollBarMax));
        Assert.True(frame.Car.PitLimiter);
        Assert.True(frame.Car.InPitLane);
        Assert.Equal(PitState.Entering, frame.Car.PitState);
    }

    [Fact]
    public void Lmu_source_reports_every_scored_car_for_the_timing_table_and_map()
    {
        byte[] buffer = InCarBuffer(playerIndex: 1);
        WriteInt32(buffer, LmuBinary.ScoringStart + 104, 3);
        WriteVehicle(buffer, 0, id: 7, driver: "A. Leader", car: "Toyota #7", carClass: "Hyper", place: 1);
        WriteVehicle(buffer, 1, id: 3, driver: "Alex", car: "Oreca #22", carClass: "LMP2", place: 2);
        WriteVehicle(buffer, 2, id: 9, driver: "C. Third", car: "Oreca #30", carClass: "LMP2", place: 3);
        int player = LmuBinary.VehicleScoringBase + LmuBinary.VehicleScoringSize;
        WriteBool(buffer, player + 196, true);
        // mTotalLaps@100, mSector@102 (2 = sector 2), mFinishStatus@103, mLapDist@104.
        BitConverter.TryWriteBytes(buffer.AsSpan(player + 100, sizeof(short)), (short)12);
        buffer[player + 102] = 2;
        buffer[player + 103] = 2;
        WriteDouble(buffer, player + 104, 1234.5);
        // mBestLapTime@144, mLastSector1/2@152/160, mLastLapTime@168, mCurSector1/2@176/184.
        WriteDouble(buffer, player + 144, 120.0);
        WriteDouble(buffer, player + 152, 30.0);
        WriteDouble(buffer, player + 160, 70.0);
        WriteDouble(buffer, player + 168, 121.0);
        WriteDouble(buffer, player + 176, 29.5);
        WriteDouble(buffer, player + 184, 69.0);
        // mNumPitstops@192, mInPits@198, mTimeBehindNext@232, mLapsBehindNext@240,
        // mTimeBehindLeader@244, mLapsBehindLeader@252, mPos@264 (x, y, z).
        BitConverter.TryWriteBytes(buffer.AsSpan(player + 192, sizeof(short)), (short)2);
        WriteBool(buffer, player + 198, true);
        WriteDouble(buffer, player + 232, 1.5);
        WriteInt32(buffer, player + 240, 0);
        WriteDouble(buffer, player + 244, 3.25);
        WriteInt32(buffer, player + 252, 1);
        WriteDouble(buffer, player + 264, 100.0);
        WriteDouble(buffer, player + 280, -50.0);
        // mPitState@457 (3 = stopped), mInGarageStall@507.
        buffer[player + 457] = 3;
        WriteBool(buffer, player + 507, true);
        using LeMansUltimateTelemetrySource source = new(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame frame));

        IReadOnlyList<FieldCar> field = Assert.IsAssignableFrom<IReadOnlyList<FieldCar>>(frame.Field);
        Assert.Equal<int>([7, 3, 9], field.Select(car => car.Id));
        Assert.Equal<int>([1, 1, 2], field.Select(car => car.ClassPlace));
        Assert.Equal(
            new FieldCar
            {
                Id = 3,
                Driver = "Alex",
                Car = "Oreca #22",
                CarClass = "LMP2",
                IsPlayer = true,
                Place = 2,
                ClassPlace = 1,
                LapsCompleted = 12,
                LapDistanceMeters = 1234.5,
                Sector = 2,
                BestLapTime = 120.0,
                LastLapTime = 121.0,
                LastLapSector1 = 30.0,
                LastLapSector2 = 40.0,
                LastLapSector3 = 51.0,
                CurrentLapSector1 = 29.5,
                // Still in sector 2, so its mark is the previous lap's and does not count yet.
                CurrentLapSector2 = null,
                GapToLeader = 3.25,
                LapsToLeader = 1,
                GapToNext = 1.5,
                LapsToNext = 0,
                InPitLane = true,
                InGarage = true,
                PitState = PitState.Stopped,
                PitStops = 2,
                FinishStatus = FinishStatus.Dnf,
                // Mirrored on X like the player's pose, so the field shares the lap traces' map.
                PositionX = -100f,
                PositionZ = -50f
            },
            field[1]);
    }

    [Fact]
    public void Lmu_source_reads_the_session_phase_sector_yellows_and_each_cars_blue_flag_and_penalties()
    {
        byte[] buffer = InCarBuffer(playerIndex: 1);
        WriteInt32(buffer, LmuBinary.ScoringStart + 104, 2);
        WriteVehicle(buffer, 0, id: 7, driver: "A. Leader", car: "Toyota #7", carClass: "Hyper", place: 1);
        WriteVehicle(buffer, 1, id: 3, driver: "E. Varga", car: "Oreca #63", carClass: "LMP2", place: 2);
        WriteBool(buffer, LmuBinary.VehicleScoringBase + LmuBinary.VehicleScoringSize + 196, true);
        // mGamePhase@108 (6 = full course yellow), mSectorFlag[3]@110 in mSector's order: index 0 is sector 3.
        // 1 is a yellow; a green sector reads above it (11 here).
        buffer[LmuBinary.ScoringStart + 108] = 6;
        buffer[LmuBinary.ScoringStart + 110] = 1;
        buffer[LmuBinary.ScoringStart + 111] = 11;
        buffer[LmuBinary.ScoringStart + 112] = 1;
        // The leader: mNumPenalties@194 and mFlag@504 (6 = blue).
        BitConverter.TryWriteBytes(buffer.AsSpan(LmuBinary.VehicleScoringBase + 194, sizeof(short)), (short)2);
        buffer[LmuBinary.VehicleScoringBase + 504] = 6;
        using LeMansUltimateTelemetrySource source = new(new InMemoryLmuSnapshotProvider(buffer));
        source.Connect();

        Assert.True(source.TryRead(out TelemetryFrame frame));

        Assert.Equal(SessionPhase.FullCourseYellow, frame.Session.Phase);
        Assert.Equal((false, true, true), (frame.Flags.Sector1Yellow, frame.Flags.Sector2Yellow, frame.Flags.Sector3Yellow));
        IReadOnlyList<FieldCar> field = Assert.IsAssignableFrom<IReadOnlyList<FieldCar>>(frame.Field);
        Assert.Equal<(int, int, bool)>([(7, 2, true), (3, 0, false)], field.Select(car => (car.Id, car.Penalties, car.BlueFlag)));
    }

    [Fact]
    public void Lmu_mapper_hands_out_the_same_field_until_scoring_changes()
    {
        LmuTelemetryMapper mapper = new(() => DateTimeOffset.UnixEpoch);
        LmuVehicleScoring car = new() { Id = 1, DriverName = "Alex", Place = 1, VehicleClass = "LMP2" };
        LmuParsedFrame parsed = CreateInCarParsedFrame(lapNumber: 3) with { Vehicles = [car] };

        IReadOnlyList<FieldCar>? first = mapper.Map(parsed).Field;
        IReadOnlyList<FieldCar>? again = mapper.Map(parsed with { Vehicles = [car with { }] }).Field;
        IReadOnlyList<FieldCar>? moved = mapper.Map(parsed with { Vehicles = [car with { LapDistance = 10 }] }).Field;

        Assert.Same(first, again);
        Assert.NotSame(first, moved);
        Assert.Equal(10, Assert.Single(Assert.IsAssignableFrom<IReadOnlyList<FieldCar>>(moved)).LapDistanceMeters);
    }

    /// <summary>A buffer with the player in the car at <paramref name="playerIndex"/>, on track at Spa.</summary>
    private static byte[] InCarBuffer(int playerIndex)
    {
        byte[] buffer = EmptyLmuBuffer();
        WriteString(buffer, LmuBinary.ScoringStart, 64, "Spa");
        WriteInt32(buffer, LmuBinary.ScoringStart + 104, playerIndex + 1);
        WriteBool(buffer, LmuBinary.ScoringStart + 115, true);
        buffer[LmuBinary.PlayerIndexOffset] = (byte)playerIndex;
        WriteBool(buffer, LmuBinary.PlayerHasVehicleOffset, true);
        return buffer;
    }

    /// <summary>Writes a vehicle scoring entry's identity: mID@0, mDriverName@4, mVehicleName@36, mPlace@199, mVehicleClass@200.</summary>
    private static void WriteVehicle(byte[] buffer, int index, int id, string driver, string car, string carClass, byte place)
    {
        int offset = LmuBinary.VehicleScoringBase + index * LmuBinary.VehicleScoringSize;
        WriteInt32(buffer, offset, id);
        WriteString(buffer, offset + 4, 32, driver);
        WriteString(buffer, offset + 36, 64, car);
        buffer[offset + 199] = place;
        WriteString(buffer, offset + 200, 32, carClass);
    }

    private static LmuParsedFrame CreateInCarParsedFrame(
        int lapNumber,
        double elapsedTime = 200.5,
        double lapStartElapsedTime = 188.0,
        double sessionTime = 200.0,
        double scoringLapTime = 12.25,
        double fuelLiters = 42.5,
        float virtualEnergy = 0f)
    {
        return new LmuParsedFrame
        {
            ScoringInfo = new LmuScoringInfo
            {
                TrackName = "Spa",
                Session = 10,
                CurrentElapsedTime = sessionTime,
                LapDistance = 7004.0,
                NumVehicles = 30,
                InRealtime = true
            },
            PlayerHasVehicle = true,
            PlayerIndex = 2,
            Telemetry = new LmuVehicleTelemetry
            {
                VehicleName = "Peugeot 9X8",
                LapNumber = lapNumber,
                ElapsedTime = elapsedTime,
                LapStartElapsedTime = lapStartElapsedTime,
                FuelLiters = fuelLiters,
                VirtualEnergy = virtualEnergy
            },
            Scoring = new LmuVehicleScoring
            {
                LapDistance = 3502.0,
                TimeIntoLap = scoringLapTime,
                CountLapFlag = 2
            }
        };
    }
}
