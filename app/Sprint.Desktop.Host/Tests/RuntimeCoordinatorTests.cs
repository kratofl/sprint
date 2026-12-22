using System.Text.Json;
using System.Text.Json.Nodes;
using Sprint.Desktop;
using Sprint.Desktop.Api.Telemetry;
using Sprint.Desktop.Core;
using Sprint.Desktop.Features.Analysis;
using Sprint.Desktop.Features.Dashes;
using Sprint.Desktop.Features.Devices;
using Sprint.Desktop.Features.Diagnostics;
using Sprint.Desktop.Features.FirstRun;
using Sprint.Desktop.Features.Input;
using Sprint.Desktop.Features.LiveCompare;
using Sprint.Desktop.Features.SessionPlanning;
using Sprint.Desktop.Features.Setup;
using Sprint.Desktop.Runtime;
using Sprint.Games.LeMansUltimate;
using Sprint.Games.LeMansUltimate.Setups;
using Xunit;

namespace Sprint.Desktop.Host.Tests;

/// <summary>
/// Focused tests for <see cref="RuntimeCoordinator"/>: does a command validate its own
/// arguments and return a clear error on bad input, and does a valid command actually
/// reach the runtime and persist. Not a smoke test of every command — one representative
/// case per validation boundary this task added.
/// </summary>
public sealed class RuntimeCoordinatorTests
{
    [Fact]
    public void MissingType_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("{}"), out string error);
            Assert.False(ok);
            Assert.Equal("command type is required", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void UnknownCommandType_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"nonsense.command"}"""), out string error);
            Assert.False(ok);
            Assert.Contains("unknown command type", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsUpdate_AppliesPatchAndPersistsAcrossReload()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(
                Command("""{"type":"settings.update","driverName":"Ada Lovelace","sidebarCollapsed":true}"""),
                out string error);

            Assert.True(ok, error);
            Assert.Equal("Ada Lovelace", runtime.Settings.DriverName);
            Assert.True(runtime.Settings.SidebarCollapsed);

            DesktopRuntime reloaded = new(dataRoot, PresetRoot);
            Assert.Equal("Ada Lovelace", reloaded.Settings.DriverName);
            Assert.True(reloaded.Settings.SidebarCollapsed);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsUpdate_AutomaticUpdatesAreOnUntilTurnedOff()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(runtime.Settings.AutoInstallUpdates);

            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","autoInstallUpdates":false}"""), out string error), error);
            Assert.False(new DesktopRuntime(dataRoot, PresetRoot).Settings.AutoInstallUpdates);

            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","autoInstallUpdates":true}"""), out error), error);
            Assert.True(new DesktopRuntime(dataRoot, PresetRoot).Settings.AutoInstallUpdates);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsUpdate_Units_AreMetricUntilChangedAndOnlyTakeTheirNames()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.Equal(UnitSystem.Metric, runtime.Settings.Units);

            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","units":"Imperial"}"""), out string error), error);
            Assert.Equal(UnitSystem.Imperial, new DesktopRuntime(dataRoot, PresetRoot).Settings.Units);

            foreach (string unknown in new[] { "imperial", "1", "Kelvin" })
            {
                Assert.False(coordinator.Execute(Command($$"""{"type":"settings.update","units":"{{unknown}}"}"""), out string rejected));
                Assert.Contains("unknown units", rejected);
            }

            Assert.Equal(UnitSystem.Imperial, runtime.Settings.Units);
            Assert.True(coordinator.Execute(Command("""{"type":"settings.reset"}"""), out error), error);
            Assert.Equal(UnitSystem.Metric, new DesktopRuntime(dataRoot, PresetRoot).Settings.Units);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsUpdate_Logo_IsUnsetUntilPicked_OnlyTakesItsNames_AndNullClearsIt()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.Null(runtime.Settings.Logo);

            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","logo":"Beta"}"""), out string error), error);
            Assert.Equal(AppLogo.Beta, new DesktopRuntime(dataRoot, PresetRoot).Settings.Logo);

            foreach (string unknown in new[] { "beta", "Build", "2", "Blue" })
            {
                Assert.False(coordinator.Execute(Command($$"""{"type":"settings.update","logo":"{{unknown}}"}"""), out string rejected));
                Assert.Contains("unknown logo", rejected);
            }

            Assert.Equal(AppLogo.Beta, runtime.Settings.Logo);

            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","logo":null}"""), out error), error);
            Assert.Null(new DesktopRuntime(dataRoot, PresetRoot).Settings.Logo);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsUpdate_UiZoom_IsSavedAtOnceAndStaysInItsRange()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.Equal(1, runtime.Settings.UiZoom);

            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","uiZoom":1.25}"""), out string error), error);
            Assert.Equal(1.25, new DesktopRuntime(dataRoot, PresetRoot).Settings.UiZoom);

            foreach (string unusable in new[] { "0.2", "3", "\"1.1\"" })
            {
                Assert.False(coordinator.Execute(Command($$"""{"type":"settings.update","uiZoom":{{unusable}}}"""), out string rejected));
                Assert.Contains("uiZoom", rejected);
            }

            Assert.Equal(1.25, runtime.Settings.UiZoom);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsColours_ChangeTheThemeTheGearRedlineAndLimitsAndPersist()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.Equal(ColourTheme.Sprint, runtime.Settings.Colours.Theme);

            Assert.True(coordinator.Execute(Command("""{"type":"settings.colours","theme":"Calm","brakeHotAbove":850}"""), out string error), error);

            ColourSettings reloaded = new DesktopRuntime(dataRoot, PresetRoot).Settings.Colours;
            Assert.Equal(ColourTheme.Calm, reloaded.Theme);
            Assert.Equal(850, reloaded.Limits.BrakeHotAbove);
            Assert.Equal(650, reloaded.Limits.BrakeWarmAbove);
            Assert.True(reloaded.GearRedline, "on unless turned off");

            Assert.True(coordinator.Execute(Command("""{"type":"settings.colours","gearRedline":false}"""), out error), error);
            reloaded = new DesktopRuntime(dataRoot, PresetRoot).Settings.Colours;
            Assert.False(reloaded.GearRedline);
            Assert.Equal(ColourTheme.Calm, reloaded.Theme);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Theory]
    [InlineData("""{"type":"settings.colours","theme":"1"}""", "theme must be Sprint, Calm or Strict")]
    [InlineData("""{"type":"settings.colours","theme":"calm"}""", "theme must be Sprint, Calm or Strict")]
    [InlineData("""{"type":"settings.colours","wearLowBelow":120}""", "wearLowBelow must be a whole number from 5 to 95")]
    [InlineData("""{"type":"settings.colours","brakeWarmAbove":900}""", "brakeHotAbove must be over brakeWarmAbove")]
    [InlineData("""{"type":"settings.colours","wearCriticalBelow":70}""", "wearCriticalBelow must be under wearLowBelow")]
    [InlineData("""{"type":"settings.colours","gearRedline":"off"}""", "gearRedline must be true or false")]
    [InlineData("""{"type":"settings.colours"}""", "no colour settings were provided")]
    public void SettingsColours_RefuseUnknownThemesAndLimitsOutOfRangeOrOrder(string json, string expected)
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.False(coordinator.Execute(Command(json), out string error));
            Assert.Equal(expected, error);
            Assert.Equal(new ColourSettings(), runtime.Settings.Colours);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsColours_HandEditedLimitsOutOfOrderLoadAsTheDefaults()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            runtime.Settings.Colours = new ColourSettings { Theme = ColourTheme.Strict, Limits = new ColourLimits { TyreWarmAbove = 30, TyreHotAbove = 20 } };
            runtime.SaveSettings();

            ColourSettings reloaded = new DesktopRuntime(dataRoot, PresetRoot).Settings.Colours;
            Assert.Equal(ColourTheme.Strict, reloaded.Theme);
            Assert.Equal(new ColourLimits(), reloaded.Limits);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsColours_AHandEditedThemeNumberOrMissingLimitsLoadAsTheDefaults()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            runtime.SaveSettings();
            string path = Path.Combine(dataRoot, "settings.json");
            JsonNode settings = JsonNode.Parse(File.ReadAllText(path)) ?? throw new InvalidOperationException("settings.json is empty");
            settings["colours"] = JsonNode.Parse("""{"theme":7,"limits":null}""");
            File.WriteAllText(path, settings.ToJsonString());

            ColourSettings reloaded = new DesktopRuntime(dataRoot, PresetRoot).Settings.Colours;
            Assert.Equal(new ColourSettings(), reloaded);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsUpdate_SwitchingChannel_ResetsAutomaticInstallsToThatChannelsDefault()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","updateChannel":"pre-release"}"""), out string error), error);
            Assert.False(runtime.Settings.AutoInstallUpdates);

            // Opted in on pre-release, the same channel again keeps the choice.
            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","autoInstallUpdates":true}"""), out error), error);
            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","updateChannel":"pre-release"}"""), out error), error);
            Assert.True(runtime.Settings.AutoInstallUpdates);

            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","autoInstallUpdates":false}"""), out error), error);
            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","updateChannel":"stable"}"""), out error), error);
            Assert.True(new DesktopRuntime(dataRoot, PresetRoot).Settings.AutoInstallUpdates);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsUpdate_DashesViewMode_PersistsAndRejectsUnknownModes()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","dashesUiViewMode":"list"}"""), out string error), error);
            Assert.Equal("list", new DesktopRuntime(dataRoot, PresetRoot).Settings.DashesUI.ViewMode);

            Assert.False(coordinator.Execute(Command("""{"type":"settings.update","dashesUiViewMode":"cards"}"""), out string rejected));
            Assert.Contains("dashes UI view mode", rejected);
            Assert.Equal("list", runtime.Settings.DashesUI.ViewMode);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void CloudConfigure_RecordsTheFirstRunAnswerAndPersistsIt()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.False(runtime.Settings.Cloud.SetupDone);

            bool ok = coordinator.Execute(Command("""{"type":"cloud.configure","server":"SelfHosted","storage":"Both"}"""), out string error);

            Assert.True(ok, error);
            DesktopRuntime reloaded = new(dataRoot, PresetRoot);
            Assert.True(reloaded.Settings.Cloud.SetupDone);
            Assert.Equal(CloudServerChoice.SelfHosted, reloaded.Settings.Cloud.Server);
            Assert.Equal(CloudStorageMode.Both, reloaded.Settings.Cloud.Storage);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void CloudConfigure_RejectsAnUnknownStorageMode()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"cloud.configure","storage":"Everywhere"}"""), out string error);

            Assert.False(ok);
            Assert.Contains("storage", error);
            Assert.False(runtime.Settings.Cloud.SetupDone);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsUpdate_NoRecognizedFields_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"settings.update","unknownField":123}"""), out string error);
            Assert.False(ok);
            Assert.Equal("no recognized settings fields were provided", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SettingsUpdate_TraceExpiry_IsOffUntilSetAndThenDeletesOldLapsTelemetryAtOnce()
    {
        string dataRoot = NewTempDataRoot();
        try
        {
            DesktopRuntime runtime = new(dataRoot, PresetRoot);
            LocalLapHistoryStore history = new(Path.Combine(dataRoot, "lap-history"));
            LocalLapTraceStore traces = new(Path.Combine(dataRoot, "lap-traces"));
            RuntimeCoordinator coordinator = new(runtime, traceRetention: new LapTraceRetention(traces, history));
            LapHistorySession old = new()
            {
                Id = "old",
                StartedAt = DateTimeOffset.UtcNow.AddDays(-200),
                Context = new LapHistoryContext { Game = "LMU", TrackCourse = "Spa", CarModel = "963" },
            };
            for (int lap = 1; lap <= 7; lap++)
            {
                string traceId = LapTraceId.For(old.Id, lap);
                traces.Save(traceId, new LapChannelTrace { PositionStep = 0.5, Channels = { [LapTraceChannels.SpeedKph] = [1, 2, 3] } });
                old.Laps.Add(new LapHistoryRecord { LapNumber = lap, IsValid = true, LapTimeSeconds = 120 + lap, TraceId = traceId });
            }

            history.Save(old);
            Assert.Equal(0, runtime.Settings.SessionPlanner.TraceExpiryDays);

            Assert.False(coordinator.Execute(Command("""{"type":"settings.update","traceExpiryDays":-1}"""), out string rejected));
            Assert.Contains("traceExpiryDays", rejected);
            Assert.False(coordinator.Execute(Command("""{"type":"settings.update","traceExpiryDays":"90"}"""), out _));
            Assert.Equal(7, traces.Usage().Laps);

            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","traceExpiryDays":90}"""), out string error), error);

            // The five fastest laps of the car and track keep theirs, however old.
            Assert.Equal(5, traces.Usage().Laps);
            Assert.Equal(90, new DesktopRuntime(dataRoot, PresetRoot).Settings.SessionPlanner.TraceExpiryDays);

            Assert.True(coordinator.Execute(Command("""{"type":"settings.update","traceExpiryDays":0}"""), out error), error);
            Assert.Equal(0, new DesktopRuntime(dataRoot, PresetRoot).Settings.SessionPlanner.TraceExpiryDays);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void ControlsUpdate_RejectsBindingMissingCommand()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(
                Command("""{"type":"controls.update","bindings":[{"input":"button:1"}]}"""),
                out string error);

            Assert.False(ok);
            Assert.Empty(runtime.Controls.Bindings);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void ControlsUpdate_ReplacesBindingsAndPersists()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(
                Command("""{"type":"controls.update","bindings":[{"input":"button:1","command":"push-to-talk"}]}"""),
                out string error);

            Assert.True(ok, error);
            Sprint.Desktop.Features.Input.InputBinding binding = Assert.Single(runtime.Controls.Bindings);
            Assert.Equal("button:1", binding.Input);
            Assert.Equal("push-to-talk", binding.Command);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesAdd_UnknownCatalogId_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"devices.add","catalogId":"does-not-exist"}"""), out string error);
            Assert.False(ok);
            Assert.Equal("catalog device not found", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesAddThenUpdate_RoundTripsFields()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out string addError), addError);
            SavedDevice device = Assert.Single(runtime.Devices);

            bool ok = coordinator.Execute(
                Command($$"""
                {"type":"devices.update","deviceId":"{{device.Id}}","name":"Mirror","rotation":90,"offsetX":3,"offsetY":4,"margin":2,"dashId":"default"}
                """),
                out string error);

            Assert.True(ok, error);
            Assert.Equal("Mirror", device.Name);
            Assert.Equal(DeviceOrientation.Landscape, device.Orientation);
            Assert.Equal(3, device.OffsetX);
            Assert.Equal(4, device.OffsetY);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void AWheelButtonIsAssignedByPressingItAndThenTurnsThePage()
    {
        string dataRoot = NewTempDataRoot();
        try
        {
            DesktopRuntime runtime = new(dataRoot, PresetRoot);
            DashPageCycle pages = new();
            RuntimeCoordinator coordinator = new(runtime, pageCycle: pages);
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            SavedDevice device = Assert.Single(runtime.Devices);
            Assert.True(coordinator.Execute(Command($$"""{"type":"devices.update","deviceId":"{{device.Id}}","name":"Wheel","rotation":0,"offsetX":0,"offsetY":0,"margin":0,"dashId":"default"}"""), out string updateError), updateError);

            // Not a function this device has.
            Assert.False(coordinator.Execute(Command($$"""{"type":"devices.buttonListen","deviceId":"{{device.Id}}","command":"engine.start"}"""), out _));

            Assert.True(coordinator.Execute(Command($$"""{"type":"devices.buttonListen","deviceId":"{{device.Id}}","command":"dash.page.next"}"""), out string listenError), listenError);
            coordinator.Press(new HardwareInputEvent(1, 2, "button:5"));

            DeviceBinding binding = Assert.Single(device.Bindings);
            Assert.Equal(("button:5", "dash.page.next"), (binding.Input, binding.Command));
            Assert.Null(pages.CurrentPageId(device.Id));

            // Now the press runs it.
            coordinator.Press(new HardwareInputEvent(1, 2, "button:5"));
            Assert.NotNull(pages.CurrentPageId(device.Id));

            Assert.True(coordinator.Execute(Command($$"""{"type":"devices.buttonClear","deviceId":"{{device.Id}}","command":"dash.page.next"}"""), out _));
            Assert.Empty(device.Bindings);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void AButtonAssignedToAnotherFunctionMovesThere()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            SavedDevice device = Assert.Single(runtime.Devices);
            Assert.True(coordinator.Execute(Command($$"""{"type":"devices.update","deviceId":"{{device.Id}}","name":"Wheel","rotation":0,"offsetX":0,"offsetY":0,"margin":0,"dashId":"default"}"""), out _));

            foreach (string function in new[] { "dash.page.next", "dash.page.prev" })
            {
                Assert.True(coordinator.Execute(Command($$"""{"type":"devices.buttonListen","deviceId":"{{device.Id}}","command":"{{function}}"}"""), out string error), error);
                coordinator.Press(new HardwareInputEvent(1, 2, "button:7"));
            }

            Assert.Equal("dash.page.prev", Assert.Single(device.Bindings).Command);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesUpdate_RotationChangeReorientsTheStoredCaptureRegion()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            SavedDevice device = Assert.Single(runtime.Devices);
            Assert.Equal(DeviceOrientation.Portrait, device.Orientation);

            Assert.True(
                coordinator.Execute(
                    Command($$"""{"type":"devices.captureRegion","deviceId":"{{device.Id}}","x":10,"y":20,"width":200,"height":100}"""),
                    out string captureError),
                captureError);

            // Portrait -> Landscape flips which axis is "wide", so the saved capture region -- a
            // rectangle in the panel's own axes -- has to swap with it or it keeps describing the
            // wrong shape (mirrors the deleted Avalonia client's MainWindow.SetDeviceRotation).
            bool ok = coordinator.Execute(
                Command($$"""
                {"type":"devices.update","deviceId":"{{device.Id}}","name":"{{device.Name}}","rotation":90,"offsetX":0,"offsetY":0,"margin":0,"dashId":"default"}
                """),
                out string error);

            Assert.True(ok, error);
            Assert.Equal(DeviceOrientation.Landscape, device.Orientation);
            Assert.NotNull(device.CaptureRegion);
            Assert.Equal(100, device.CaptureRegion!.Width);
            Assert.Equal(200, device.CaptureRegion!.Height);

            DesktopRuntime reloaded = new(dataRoot, PresetRoot);
            SavedDevice reloadedDevice = reloaded.Devices.Single();
            Assert.Equal(100, reloadedDevice.CaptureRegion!.Width);
            Assert.Equal(200, reloadedDevice.CaptureRegion!.Height);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesUpdate_RotationChangeWithoutACaptureRegionLeavesItUnset()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            SavedDevice device = Assert.Single(runtime.Devices);

            bool ok = coordinator.Execute(
                Command($$"""
                {"type":"devices.update","deviceId":"{{device.Id}}","name":"{{device.Name}}","rotation":90,"offsetX":0,"offsetY":0,"margin":0,"dashId":"default"}
                """),
                out string error);

            Assert.True(ok, error);
            Assert.Null(device.CaptureRegion);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesCaptureRegion_RejectsNonPositiveSize()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            SavedDevice device = Assert.Single(runtime.Devices);

            bool ok = coordinator.Execute(
                Command($$"""{"type":"devices.captureRegion","deviceId":"{{device.Id}}","x":0,"y":0,"width":0,"height":100}"""),
                out string error);

            Assert.False(ok);
            Assert.Equal("a capture region needs a positive size", error);
            Assert.Null(device.CaptureRegion);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void ABrowserDisplayIsAddedAt1024x576AndKeepsAValidatedResolutionAndBackground()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"browser-display"}"""), out string addError), addError);
            SavedDevice device = Assert.Single(runtime.Devices);
            Assert.True(BrowserDisplays.Is(device));
            Assert.Equal((1024, 576, DeviceOrientation.Landscape, false), (device.Width, device.Height, device.Orientation, device.Transparent));

            Assert.True(coordinator.Execute(Command($$"""{"type":"devices.resolution","deviceId":"{{device.Id}}","width":720,"height":1080}"""), out string sizeError), sizeError);
            Assert.True(coordinator.Execute(Command($$"""{"type":"devices.transparent","deviceId":"{{device.Id}}","transparent":true}"""), out string backgroundError), backgroundError);

            SavedDevice reloaded = new DesktopRuntime(dataRoot, PresetRoot).Devices.Single();
            Assert.Equal((720, 1080, DeviceOrientation.Portrait, true), (reloaded.Width, reloaded.Height, reloaded.Orientation, reloaded.Transparent));

            Assert.False(coordinator.Execute(Command($$"""{"type":"devices.resolution","deviceId":"{{device.Id}}","width":1921,"height":1080}"""), out string tooWide));
            Assert.Equal("a browser display is 100 to 1920 pixels wide and 100 to 1080 high", tooWide);
            Assert.False(coordinator.Execute(Command($$"""{"type":"devices.resolution","deviceId":"{{device.Id}}","width":800,"height":99}"""), out _));
            Assert.False(coordinator.Execute(Command($$"""{"type":"devices.resolution","deviceId":"{{device.Id}}","width":800}"""), out string missing));
            Assert.Equal("width and height are required", missing);
            Assert.False(coordinator.Execute(Command($$"""{"type":"devices.transparent","deviceId":"{{device.Id}}","transparent":"yes"}"""), out string notBool));
            Assert.Equal("transparent is required", notBool);
            Assert.Equal((720, 1080, true), (device.Width, device.Height, device.Transparent));
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void ABrowserDisplayIsNoPanelAndAPanelHasNoBrowserSettings()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"browser-display"}"""), out _));
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            SavedDevice browser = runtime.Devices.Single(BrowserDisplays.Is);
            SavedDevice panel = runtime.Devices.Single(device => !BrowserDisplays.Is(device));

            // Renaming keeps working; turning, shifting or insetting it does not.
            Assert.True(coordinator.Execute(
                Command($$"""{"type":"devices.update","deviceId":"{{browser.Id}}","name":"Headset","rotation":90,"offsetX":0,"offsetY":0,"margin":0,"dashId":"default"}"""),
                out string renameError), renameError);
            Assert.Equal("Headset", browser.Name);
            Assert.False(coordinator.Execute(
                Command($$"""{"type":"devices.update","deviceId":"{{browser.Id}}","name":"Headset","rotation":0,"offsetX":0,"offsetY":0,"margin":0,"dashId":"default"}"""),
                out string rotateError));
            Assert.Equal("a browser display has no orientation, offset or margin", rotateError);
            Assert.False(coordinator.Execute(
                Command($$"""{"type":"devices.update","deviceId":"{{browser.Id}}","name":"Headset","rotation":90,"offsetX":0,"offsetY":0,"margin":4,"dashId":"default"}"""),
                out _));
            Assert.False(coordinator.Execute(Command($$"""{"type":"devices.purpose","deviceId":"{{browser.Id}}","purpose":"rear-view-mirror"}"""), out string mirrorError));
            Assert.Equal("a browser display cannot mirror the desktop", mirrorError);
            Assert.True(coordinator.Execute(Command($$"""{"type":"devices.purpose","deviceId":"{{browser.Id}}","purpose":"lap-times"}"""), out _));

            Assert.False(coordinator.Execute(Command($$"""{"type":"devices.resolution","deviceId":"{{panel.Id}}","width":800,"height":480}"""), out string panelSize));
            Assert.Equal("only a browser display has a resolution to set", panelSize);
            Assert.False(coordinator.Execute(Command($$"""{"type":"devices.transparent","deviceId":"{{panel.Id}}","transparent":true}"""), out _));
            Assert.False(panel.Transparent);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesSave_TogglesDisabledAndPersists()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            SavedDevice device = Assert.Single(runtime.Devices);

            bool ok = coordinator.Execute(
                Command($$"""{"type":"devices.save","deviceId":"{{device.Id}}","disabled":true}"""),
                out string error);

            Assert.True(ok, error);
            Assert.True(device.Disabled);

            DesktopRuntime reloaded = new(dataRoot, PresetRoot);
            Assert.True(reloaded.Devices.Single().Disabled);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesDashRules_ReplacesTheListAndRejectsAnUnknownDashOrKind()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            SavedDevice device = Assert.Single(runtime.Devices);
            string dashId = runtime.DashLayouts.First().Id;

            Assert.True(coordinator.Execute(
                Command($$"""{"type":"devices.dashRules","deviceId":"{{device.Id}}","rules":[{"kind":"class","value":" Hypercar ","dashId":"{{dashId}}"}]}"""),
                out string error), error);
            Assert.False(coordinator.Execute(
                Command($$"""{"type":"devices.dashRules","deviceId":"{{device.Id}}","rules":[{"kind":"class","value":"LMP2","dashId":"missing"}]}"""),
                out string missing));
            Assert.Equal("no dash 'missing'", missing);
            Assert.False(coordinator.Execute(
                Command($$"""{"type":"devices.dashRules","deviceId":"{{device.Id}}","rules":[{"kind":"track","value":"Spa","dashId":"{{dashId}}"}]}"""),
                out _));

            DesktopRuntime reloaded = new(dataRoot, PresetRoot);
            DeviceDashRule rule = Assert.Single(reloaded.Devices.Single().DashRules);
            Assert.Equal(("class", "Hypercar", dashId), (rule.Kind, rule.Value, rule.DashId));

            // Deleting the dash takes its rules with it, so the list can be sent again.
            runtime.DeleteDashLayout(runtime.DashLayouts.First(layout => layout.Id == dashId));
            Assert.Empty(runtime.Devices.Single().DashRules);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashAllDevicesRules_AreCheckedLikeADevicesKeptAndGoWithTheirDash()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            string dashId = runtime.DashLayouts.First().Id;

            Assert.True(coordinator.Execute(
                Command($$"""{"type":"dash.allDevicesRules","rules":[{"kind":"car","value":"Hypercar BMW","dashId":"{{dashId}}"}]}"""),
                out string error), error);
            Assert.False(coordinator.Execute(
                Command("""{"type":"dash.allDevicesRules","rules":[{"kind":"class","value":"LMP2","dashId":"missing"}]}"""),
                out string missing));
            Assert.Equal("no dash 'missing'", missing);

            DeviceDashRule rule = Assert.Single(new DesktopRuntime(dataRoot, PresetRoot).Settings.DashRules);
            Assert.Equal(("car", "Hypercar BMW", dashId), (rule.Kind, rule.Value, rule.DashId));

            runtime.DeleteDashLayout(runtime.DashLayouts.First(layout => layout.Id == dashId));
            Assert.Empty(runtime.Settings.DashRules);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesMultiDial_RenamesAPositionAndPersists()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"bavarian-omega-v2-pro"}"""), out _));
            SavedDevice device = Assert.Single(runtime.Devices);

            Assert.True(coordinator.Execute(
                Command($$"""{"type":"devices.multiDial","deviceId":"{{device.Id}}","position":0,"label":" STRAT ","color":"#4a6cdc"}"""),
                out string error), error);
            DesktopRuntime reloaded = new(dataRoot, PresetRoot);
            MultiDialSettings? saved = reloaded.Devices.Single().MultiDial;
            Assert.NotNull(saved);
            Assert.Equal(new MultiDialLabel("STRAT", "#4A6CDC"), saved.Positions[0]);
            Assert.Equal("TC2", saved.Positions[1].Label);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashModes_ADialPositionSwitchesOneOnAndDeletingItForgetsItEverywhere()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"bavarian-omega-v2-pro"}"""), out _));
            SavedDevice device = Assert.Single(runtime.Devices);

            Assert.True(coordinator.Execute(Command("""{"type":"dash.mode.create","id":"fuel-save","name":" Fuel save "}"""), out string error), error);
            Assert.False(coordinator.Execute(Command("""{"type":"dash.mode.create","id":"other","name":"fuel SAVE"}"""), out _), "a second mode by the same name");
            Assert.False(coordinator.Execute(Command("""{"type":"dash.mode.create","id":"race","name":"Racing"}"""), out _), "a session's id");
            Assert.True(coordinator.Execute(
                Command($$"""{"type":"devices.multiDial","deviceId":"{{device.Id}}","position":3,"mode":"fuel-save"}"""),
                out error), error);
            Assert.False(coordinator.Execute(
                Command($$"""{"type":"devices.multiDial","deviceId":"{{device.Id}}","position":3,"mode":"wet"}"""),
                out _), "a mode that does not exist");

            DashLayout dash = runtime.DashLayouts.First();
            dash.Pages[0].ShowIn = ["race", "fuel-save"];
            runtime.SaveDashLayout(dash);

            Assert.True(coordinator.Execute(Command("""{"type":"dash.mode.rename","id":"fuel-save","name":"Save fuel"}"""), out error), error);
            Assert.Equal("Save fuel", Assert.Single(runtime.Settings.DashModes).Name);
            Assert.Equal("fuel-save", runtime.Devices.Single().MultiDial?.Modes[3]);
            Assert.Equal("FUEL", runtime.Devices.Single().MultiDial?.Positions[3].Label);

            Assert.True(coordinator.Execute(Command("""{"type":"dash.mode.delete","id":"fuel-save"}"""), out error), error);
            DesktopRuntime reloaded = new(dataRoot, PresetRoot);
            Assert.Empty(reloaded.Settings.DashModes);
            Assert.Null(reloaded.Devices.Single().MultiDial?.Modes[3]);
            Assert.Equal(["race"], reloaded.DashLayouts.Single(layout => layout.Id == dash.Id).Pages[0].ShowIn);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesMultiDial_RejectsABadColourAndADeviceWithoutADial()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"bavarian-omega-v2-pro"}"""), out _));
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            SavedDevice omega = runtime.Devices.First(device => device.PresetId == "bavarian-omega-v2-pro");
            SavedDevice screen = runtime.Devices.First(device => device.PresetId == "generic-vocore");

            Assert.False(coordinator.Execute(
                Command($$"""{"type":"devices.multiDial","deviceId":"{{omega.Id}}","position":0,"label":"STRAT","color":"blue"}"""),
                out string error));
            Assert.Equal("color must be #RRGGBB", error);
            Assert.False(coordinator.Execute(
                Command($$"""{"type":"devices.multiDial","deviceId":"{{screen.Id}}","position":0,"label":"STRAT","color":"#4A6CDC"}"""),
                out error));
            Assert.Equal("device has no multi-dial", error);
            Assert.Null(omega.MultiDial);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Theory]
    [InlineData("""{"type":"dashAlerts.update","enabled":false}""", "alertType is required")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"nope","enabled":false}""", "unknown alert type: nope")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"flag"}""", "no alert settings were provided")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"flag","enabled":"yes"}""", "enabled must be true or false")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"flag","size":"huge"}""", "size must be strip or full")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"flag","durationSeconds":31}""", "durationSeconds must be from 1 to 30")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"lap_summary","durationSeconds":16}""", "durationSeconds must be from 1 to 15")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"flag","durationSeconds":0.5}""", "durationSeconds must be from 1 to 30")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"tc_change","lapsLeft":3}""", "lapsLeft is only for fuel_low")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"fuel_low","lapsLeft":10}""", "lapsLeft must be a whole number from 1 to 9")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"fuel_low","lapsLeft":2.5}""", "lapsLeft must be a whole number from 1 to 9")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"fuel_low","oilLimitCelsius":120}""", "oilLimitCelsius is only for engine_warning")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"engine_warning","enabled":false,"waterLimitCelsius":200}""", "waterLimitCelsius must be a whole number from 60 to 160")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"fuel_low","lapsLeft":5,"warningLapsLeft":3}""", "warningLapsLeft must not be under lapsLeft")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"launch","enabled":false,"rpmFrom":7000,"rpmTo":6500}""", "rpmTo must not be under rpmFrom")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"launch","speedKmh":0}""", "speedKmh must be a whole number from 1 to 50")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"flag","liftPoint":200}""", "liftPoint is only for lift_now")]
    [InlineData("""{"type":"dashAlerts.update","alertType":"lift_now","liftPoint":256}""", "liftPoint must be a whole number from 0 to 255")]
    public void DashAlertsUpdate_RejectsBadInputAndChangesNothing(string json, string expected)
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            // A valid field beside the bad one must not be applied either.
            Assert.False(coordinator.Execute(Command(json), out string error));
            Assert.Equal(expected, error);
            Assert.Equal(DashAlertTypes.Defaults, runtime.Settings.DashAlerts.Alerts);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashAlertsUpdate_MovesThePairsOtherEndAlongInsteadOfCrossingIt()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            // LOW FUEL (2) above the first level (4) takes the first level with it; the first level
            // below LOW FUEL takes LOW FUEL down.
            Assert.True(coordinator.Execute(Command("""{"type":"dashAlerts.update","alertType":"fuel_low","lapsLeft":6}"""), out string error), error);
            Assert.Equal((6, 6), (runtime.Settings.DashAlerts.Of("fuel_low").LapsLeft, runtime.Settings.DashAlerts.Of("fuel_low").WarningLapsLeft));
            Assert.True(coordinator.Execute(Command("""{"type":"dashAlerts.update","alertType":"fuel_low","warningLapsLeft":3}"""), out error), error);
            Assert.Equal((3, 3), (runtime.Settings.DashAlerts.Of("fuel_low").LapsLeft, runtime.Settings.DashAlerts.Of("fuel_low").WarningLapsLeft));

            Assert.True(coordinator.Execute(Command("""{"type":"dashAlerts.update","alertType":"launch","rpmFrom":7000}"""), out error), error);
            Assert.Equal((7000, 7000), (runtime.Settings.DashAlerts.Of("launch").RpmFrom, runtime.Settings.DashAlerts.Of("launch").RpmTo));
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashAlertsUpdate_PatchesOneTypeAndPersists()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            JsonElement update = Command("""{"type":"dashAlerts.update","alertType":"fuel_low","size":"full","untilAck":false,"durationSeconds":4,"lapsLeft":3}""");
            Assert.True(coordinator.Execute(update, out string error), error);
            // The same patch again is fine and changes nothing.
            Assert.True(coordinator.Execute(update, out error), error);
            Assert.True(coordinator.Execute(Command("""{"type":"dashAlerts.update","alertType":"arb_change","enabled":true,"invertColors":true}"""), out error), error);

            DashAlertSettings fuel = new("fuel_low", true, DashAlertSize.Full, false, 4, false, 3, 4);
            DashAlertSettings arb = new("arb_change", true, DashAlertSize.Strip, true, 2, false);
            Assert.Equal(fuel, runtime.Settings.DashAlerts.Of("fuel_low"));
            Assert.Equal(arb, runtime.Settings.DashAlerts.Of("arb_change"));

            AppDashAlerts reloaded = new DesktopRuntime(dataRoot, PresetRoot).Settings.DashAlerts;
            Assert.Equal(AppDashAlerts.Default.With(fuel).With(arb).Alerts, reloaded.Alerts);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashAlertsUpdate_SetsTheEngineLimitsTheDashesWarnFromAndPersistsThem()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"dashAlerts.update","alertType":"engine_warning","waterLimitCelsius":105}"""), out string error), error);

            DashAlertSettings engine = runtime.Settings.DashAlerts.Of("engine_warning");
            Assert.Equal((105, 130), (engine.WaterLimitCelsius, engine.OilLimitCelsius));
            DashAlert stamped = engine.ToLayoutAlert();
            Assert.Equal((105, 130), (stamped.WaterLimitCelsius, stamped.OilLimitCelsius));
            Assert.Equal(engine, new DesktopRuntime(dataRoot, PresetRoot).Settings.DashAlerts.Of("engine_warning"));
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashAlertsUpdate_SetsTheLaunchWindowAndTheLiftPointAndPersistsThem()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"dashAlerts.update","alertType":"launch","rpmFrom":4500,"rpmTo":5200,"speedKmh":16}"""), out string error), error);
            Assert.True(coordinator.Execute(Command("""{"type":"dashAlerts.update","alertType":"lift_now","liftPoint":200}"""), out error), error);

            DashAlertSettings launch = runtime.Settings.DashAlerts.Of("launch");
            Assert.Equal((4500, 5200, 16, 50), (launch.RpmFrom, launch.RpmTo, launch.SpeedKmh, launch.ClutchPercent));
            Assert.Equal(200, runtime.Settings.DashAlerts.Of("lift_now").ToLayoutAlert().LiftPoint);
            AppDashAlerts reloaded = new DesktopRuntime(dataRoot, PresetRoot).Settings.DashAlerts;
            Assert.Equal((launch, 200), (reloaded.Of("launch"), reloaded.Of("lift_now").LiftPoint));
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void Ack_IsAButtonOnEveryDeviceAndAPressOrTheCommandAcknowledgesEveryDash()
    {
        string dataRoot = NewTempDataRoot();
        try
        {
            DesktopRuntime runtime = new(dataRoot, PresetRoot);
            Acknowledgements acknowledgements = new();
            RuntimeCoordinator coordinator = new(runtime, acknowledgements: acknowledgements);
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"bavarian-omega-v2-pro"}"""), out _));
            Assert.All(
                coordinator.ButtonFunctionsByDevice().Values,
                functions => Assert.Contains(new ButtonFunction("acknowledge", "Acknowledge"), functions));

            Assert.True(coordinator.Execute(Command("""{"type":"acknowledge"}"""), out string error), error);
            Assert.Equal(1, acknowledgements.Count);

            SavedDevice wheel = runtime.Devices.First(device => device.PresetId == "bavarian-omega-v2-pro");
            Assert.True(coordinator.Execute(Command($$"""{"type":"devices.buttonListen","deviceId":"{{wheel.Id}}","command":"acknowledge"}"""), out error), error);
            coordinator.Press(new HardwareInputEvent(1, 2, "button:9"));
            Assert.Equal(1, acknowledgements.Count);
            coordinator.Press(new HardwareInputEvent(1, 2, "button:9"));
            Assert.Equal(2, acknowledgements.Count);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void MarkThisSpot_IsAButtonOnEveryDeviceAndAPressReachesTheMarkers()
    {
        string dataRoot = NewTempDataRoot();
        try
        {
            DesktopRuntime runtime = new(dataRoot, PresetRoot);
            TrackMarkers markers = new(new LapNotes(Path.Combine(dataRoot, "lap-notes.json")), () => "");
            RuntimeCoordinator coordinator = new(runtime, markers: markers);
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"generic-vocore"}"""), out _));
            Assert.True(coordinator.Execute(Command("""{"type":"devices.add","catalogId":"bavarian-omega-v2-pro"}"""), out _));
            Assert.All(
                coordinator.ButtonFunctionsByDevice().Values,
                functions => Assert.Contains(new ButtonFunction("lap.mark", "Mark this spot"), functions));

            SavedDevice wheel = runtime.Devices.First(device => device.PresetId == "bavarian-omega-v2-pro");
            Assert.True(coordinator.Execute(Command($$"""{"type":"devices.buttonListen","deviceId":"{{wheel.Id}}","command":"lap.mark"}"""), out string error), error);
            coordinator.Press(new HardwareInputEvent(1, 2, "button:9"));
            Assert.False(markers.Take());
            coordinator.Press(new HardwareInputEvent(1, 2, "button:9"));
            Assert.True(markers.Take());
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashCreate_UnknownProfile_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"dash.create","profileId":"does-not-exist"}"""), out string error);
            Assert.False(ok);
            Assert.Equal("unknown screen profile", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashSave_PinsIdAndCategoryRegardlessOfPayload()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"dash.create","name":"Mine","category":"Race"}"""), out string error), error);
            DashLayout created = runtime.DashLayouts.Single(layout => layout.Name == "Mine");

            string staleLayout = """
                {"id":"default","category":"Practice","name":"Renamed","gridCols":20,"gridRows":12,"pages":[{"id":"main","name":"Main","widgets":[]}]}
                """;
            bool ok = coordinator.Execute(
                Command($$"""{"type":"dash.save","dashId":"{{created.Id}}","layout":{{staleLayout}} }"""),
                out error);

            Assert.True(ok, error);
            DashLayout saved = runtime.DashLayouts.Single(layout => layout.Name == "Renamed");
            Assert.Equal(created.Id, saved.Id);
            Assert.Equal("Race", saved.Category);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashSave_KeepsAnAlertsOwnDisplayMode_AcrossARestart()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            DashLayout dash = runtime.DashLayouts.First();
            string layout = """
                {"name":"Boxed","gridCols":20,"gridRows":12,"pages":[{"id":"main","name":"Main","widgets":[]}],
                 "alerts":[{"id":"tc_change","type":"tc_change","enabled":true,"col":6,"row":3,"colSpan":8,"rowSpan":6,"displayMode":"center","colorToken":"ice","durationSeconds":2,"invertColors":false}]}
                """;
            bool ok = coordinator.Execute(Command($$"""{"type":"dash.save","dashId":"{{dash.Id}}","layout":{{layout}} }"""), out string error);

            Assert.True(ok, error);
            DashAlert alert = Assert.Single(new DesktopRuntime(dataRoot, PresetRoot).DashLayouts.Single(saved => saved.Id == dash.Id).Alerts);
            Assert.Equal("center", alert.DisplayMode);
            Assert.False(alert.UsesGlobalSettings);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashSave_KeepsTheDashsOwnLapReviewBoxes_AcrossARestart()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            DashLayout dash = runtime.DashLayouts.First();
            string layout = """
                {"name":"Review","gridCols":20,"gridRows":12,"pages":[{"id":"main","name":"Main","widgets":[]}],"alerts":[],
                 "lapReview":{"cells":["sector1","sector2","sector3","energy_used","fuel_used","none"]}}
                """;
            bool ok = coordinator.Execute(Command($$"""{"type":"dash.save","dashId":"{{dash.Id}}","layout":{{layout}} }"""), out string error);

            Assert.True(ok, error);
            // The host does not model the boxes; it keeps them for the renderer and the designer as they came.
            DashLayout saved = new DesktopRuntime(dataRoot, PresetRoot).DashLayouts.Single(candidate => candidate.Id == dash.Id);
            Assert.NotNull(saved.ExtensionData);
            Assert.Equal(
                ["sector1", "sector2", "sector3", "energy_used", "fuel_used", "none"],
                saved.ExtensionData["lapReview"].GetProperty("cells").EnumerateArray().Select(cell => cell.GetString()));
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    /// <summary>The dash seeded from the default preset (the presets seed it, Endurance and Hypercar).</summary>
    private static DashLayout DefaultDash(DesktopRuntime runtime) => runtime.DashLayouts.Single(dash => dash.Id == "default");

    [Fact]
    public void DashDelete_DeletesEveryDashEvenTheLast_AndItStaysGone()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            foreach (DashLayout dash in runtime.DashLayouts.ToList())
            {
                bool ok = coordinator.Execute(Command($$"""{"type":"dash.delete","dashId":"{{dash.Id}}"}"""), out string error);
                Assert.True(ok, error);
            }

            Assert.Empty(runtime.DashLayouts);
            Assert.Empty(new DesktopRuntime(dataRoot, PresetRoot).DashLayouts);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashCreate_Blank_FitsTheProfileWithOneEmptyPage()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(
                Command("""{"type":"dash.create","profileId":"portrait-480x800","name":"  Quali  ","category":"qualifying"}"""),
                out string error);

            Assert.True(ok, error);
            DashLayout created = runtime.DashLayouts.Single(layout => layout.Name == "Quali");
            // The profile names the screen; the grid keeps its own tracks.
            Assert.Equal("portrait-480x800", created.ScreenProfileId);
            Assert.True(created.HasTracks);
            Assert.Equal((DashTracks.Cols, DashTracks.Rows), (created.GridCols, created.GridRows));
            DashPage page = Assert.Single(created.Pages);
            Assert.Equal("gear", Assert.Single(page.Widgets).Type);
            Assert.Equal("Qualifying", created.Category);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashCreate_FromSource_CopiesRefittedAndKeepsTheSourceCategoryUnlessGiven()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            DashLayout source = DefaultDash(runtime);
            Assert.True(coordinator.Execute(Command($$"""{"type":"dash.setCategory","dashId":"{{source.Id}}","category":"Endurance"}"""), out string error), error);

            Assert.True(coordinator.Execute(Command($$"""{"type":"dash.create","sourceDashId":"{{source.Id}}","profileId":"square-800x800"}"""), out error), error);
            Assert.True(coordinator.Execute(Command($$"""{"type":"dash.create","sourceDashId":"{{source.Id}}","name":"Loose","category":null}"""), out error), error);

            DashLayout copy = runtime.DashLayouts.Single(layout => layout.Name == $"{source.Name} copy");
            Assert.NotEqual(source.Id, copy.Id);
            Assert.Equal("square-800x800", copy.ScreenProfileId);
            Assert.Equal(source.Pages.Count, copy.Pages.Count);
            Assert.Equal("Endurance", copy.Category);

            DashLayout loose = runtime.DashLayouts.Single(layout => layout.Name == "Loose");
            Assert.Equal(source.ScreenProfileId, loose.ScreenProfileId);
            Assert.Null(loose.Category);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Theory]
    [InlineData("""{"type":"dash.create","sourceDashId":"missing"}""", "source dash not found")]
    [InlineData("""{"type":"dash.create","name":"   "}""", "name must not be blank")]
    [InlineData("""{"type":"dash.create","category":"Rally"}""", "unknown category")]
    public void DashCreate_RejectsBadArguments(string json, string expected)
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command(json), out string error);

            Assert.False(ok);
            Assert.Equal(expected, error);
            Assert.Equal(["default", "endurance", "hypercar"], runtime.DashLayouts.Select(dash => dash.Id).Order());
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashCategory_CreateMovesTheDash_RenameFollows_DeleteUncategorises()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            DashLayout dash = DefaultDash(runtime);

            Assert.True(coordinator.Execute(Command($$"""{"type":"dash.category.create","name":" Sprint races ","dashId":"{{dash.Id}}"}"""), out string error), error);
            Assert.Equal(["Sprint races"], runtime.Settings.CustomDashCategories);
            Assert.Equal("Sprint races", dash.Category);

            Assert.True(coordinator.Execute(Command("""{"type":"dash.category.rename","name":"sprint RACES","newName":"Sprints"}"""), out error), error);
            Assert.Equal(["Sprints"], runtime.Settings.CustomDashCategories);
            Assert.Equal("Sprints", dash.Category);

            DesktopRuntime reloaded = new(dataRoot, PresetRoot);
            Assert.Equal(["Sprints"], reloaded.Settings.CustomDashCategories);
            Assert.Equal("Sprints", DefaultDash(reloaded).Category);

            Assert.True(coordinator.Execute(Command("""{"type":"dash.category.delete","name":"Sprints"}"""), out error), error);
            Assert.Empty(runtime.Settings.CustomDashCategories);
            Assert.Null(dash.Category);
            Assert.Null(DefaultDash(new DesktopRuntime(dataRoot, PresetRoot)).Category);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Theory]
    [InlineData("""{"type":"dash.category.create","name":"  "}""", "category name is required")]
    [InlineData("""{"type":"dash.category.create","name":"race"}""", "\"race\" is a built-in category")]
    [InlineData("""{"type":"dash.category.create","name":"Other"}""", "\"Other\" is reserved")]
    [InlineData("""{"type":"dash.category.create","name":"MINE"}""", "a category named \"MINE\" already exists")]
    [InlineData("""{"type":"dash.category.rename","name":"Mine","newName":"Theirs"}""", "a category named \"Theirs\" already exists")]
    [InlineData("""{"type":"dash.category.rename","name":"Race","newName":"Races"}""", "built-in categories cannot be changed")]
    [InlineData("""{"type":"dash.category.delete","name":"Nope"}""", "category not found")]
    [InlineData("""{"type":"dash.setCategory","dashId":"default","category":"Nope"}""", "unknown category")]
    public void DashCategory_RejectsInvalidNames(string json, string expected)
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"dash.category.create","name":"Mine"}"""), out string error), error);
            Assert.True(coordinator.Execute(Command("""{"type":"dash.category.create","name":"Theirs"}"""), out error), error);

            bool ok = coordinator.Execute(Command(json), out error);

            Assert.False(ok);
            Assert.Equal(expected, error);
            Assert.Equal(["Mine", "Theirs"], runtime.Settings.CustomDashCategories);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DashCategory_RenameToADifferentCasingOfItself_IsAllowed()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"dash.category.create","name":"wet"}"""), out string error), error);

            Assert.True(coordinator.Execute(Command("""{"type":"dash.category.rename","name":"wet","newName":"Wet"}"""), out error), error);

            Assert.Equal(["Wet"], runtime.Settings.CustomDashCategories);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SetupDuplicateThenSave_RejectsOutOfRangeValue()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"setup.duplicate","setupId":"setup-baseline"}"""), out string duplicateError), duplicateError);
            string copyId = runtime.SetupPrograms.Single().Id;

            bool ok = coordinator.Execute(
                Command($$"""{"type":"setup.save","setupId":"{{copyId}}","values":{"fuelLoad":9999} }"""),
                out string error);

            Assert.False(ok);
            Assert.Contains("fuelLoad must be between", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SetupDelete_UnknownId_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"setup.delete","setupId":"does-not-exist"}"""), out string error);
            Assert.False(ok);
            Assert.Equal("setup not found", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SetupDelete_RemovesDuplicatedSetupAndPersists()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"setup.duplicate","setupId":"setup-baseline"}"""), out string duplicateError), duplicateError);
            string copyId = runtime.SetupPrograms.Single().Id;

            bool ok = coordinator.Execute(Command($$"""{"type":"setup.delete","setupId":"{{copyId}}"}"""), out string error);

            Assert.True(ok, error);
            Assert.Empty(runtime.SetupPrograms);

            DesktopRuntime reloaded = new(dataRoot, PresetRoot);
            Assert.Empty(reloaded.SetupPrograms);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void SetupDelete_CannotDeleteATemplate()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            // Templates live in SetupTemplates, never SetupPrograms, so a template id is
            // indistinguishable from an unknown one here — which is exactly the point.
            bool ok = coordinator.Execute(Command("""{"type":"setup.delete","setupId":"setup-baseline"}"""), out string error);
            Assert.False(ok);
            Assert.Equal("setup not found", error);
            Assert.Contains(runtime.SetupTemplates, template => template.Id == "setup-baseline");
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesAddCustom_MissingName_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"devices.addCustom","hasScreen":false}"""), out string error);
            Assert.False(ok);
            Assert.Empty(runtime.Devices);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesAddCustom_ScreenWithoutDriver_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(
                Command("""{"type":"devices.addCustom","name":"My Wheel","hasScreen":true}"""),
                out string error);
            Assert.False(ok);
            Assert.Equal("Choose the screen type for this wheel.", error);
            Assert.Empty(runtime.Devices);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DevicesAddCustom_ButtonsOnly_AddsDeviceWithNoScreen()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(
                Command("""{"type":"devices.addCustom","name":"My Button Box","hasScreen":false}"""),
                out string error);

            Assert.True(ok, error);
            SavedDevice device = Assert.Single(runtime.Devices);
            Assert.Equal("My Button Box", device.Name);
            Assert.Equal(0, device.Width);
            Assert.Equal(0, device.Height);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanCreate_UnknownMode_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"plan.create","mode":"sideways"}"""), out string error);
            Assert.False(ok);
            Assert.Contains("unknown plan mode", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanCreate_KeepsTheRaceKindAndItsRulesAndAnUpdateCanChangeThem()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(
                coordinator.Execute(Command("""{"type":"plan.create","track":"Fuji","kind":"Daily","tankLimitLiters":70,"virtualEnergyPercent":75}"""), out string error),
                error);
            SessionPlan plan = Assert.Single(SessionPlanningProbe.For(runtime.DataRoot).Store.LoadAll());
            Assert.Equal((PlanKind.Daily, 70.0, 75), (plan.Kind, plan.TankLimitLiters, plan.VirtualEnergyPercent));

            // Sent as null, a rule is lifted; one not sent stays.
            Assert.True(coordinator.Execute(Command($$"""{"type":"plan.update","planId":"{{plan.Id}}","tankLimitLiters":null}"""), out error), error);
            SessionPlan updated = Assert.Single(SessionPlanningProbe.For(runtime.DataRoot).Store.LoadAll());
            Assert.Equal(((double?)null, 75), (updated.TankLimitLiters, updated.VirtualEnergyPercent));

            // The race kind changes like any rule; a kind that is not one is refused.
            Assert.True(coordinator.Execute(Command($$"""{"type":"plan.update","planId":"{{plan.Id}}","kind":"Weekly"}"""), out error), error);
            Assert.Equal(PlanKind.Weekly, Assert.Single(SessionPlanningProbe.For(runtime.DataRoot).Store.LoadAll()).Kind);
            Assert.False(coordinator.Execute(Command($$"""{"type":"plan.update","planId":"{{plan.Id}}","kind":"Monthly"}"""), out error));
            Assert.Equal("kind must be Daily, Weekly, Special or Custom", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanCreate_WithoutAReserve_TakesThePlannersDefault()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"planner.settings","fuelReserveLaps":3}"""), out string settingsError), settingsError);
            Assert.True(coordinator.Execute(Command("""{"type":"plan.create","track":"Spa"}"""), out string error), error);
            Assert.True(coordinator.Execute(Command("""{"type":"plan.create","track":"Monza","fuelReserveLaps":0}"""), out error), error);

            List<SessionPlan> plans = [.. SessionPlanningProbe.For(runtime.DataRoot).Store.LoadAll()];
            Assert.Equal(3, Assert.Single(plans, plan => plan.Track == "Spa").FuelReserveLaps);
            // Defaults seed, never lock: a plan that says 0 keeps 0.
            Assert.Equal(0, Assert.Single(plans, plan => plan.Track == "Monza").FuelReserveLaps);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlannerSettings_ApplyAndPersistEveryField()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(
                Command("""{"type":"planner.settings","fuelReserveLaps":2,"fuelHistorySource":"MatchingSessionType","warnOnRaceFormatMismatch":false}"""),
                out string error);

            Assert.True(ok, error);
            SessionPlannerSettings reloaded = new DesktopRuntime(dataRoot, PresetRoot).Settings.SessionPlanner;
            Assert.Equal(2, reloaded.FuelReserveLaps);
            Assert.Equal(FuelHistorySource.MatchingSessionType, reloaded.FuelHistorySource);
            Assert.False(reloaded.WarnOnRaceFormatMismatch);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Theory]
    [InlineData("""{"type":"planner.settings"}""", "no recognized planner settings")]
    [InlineData("""{"type":"planner.settings","fuelReserveLaps":-1}""", "fuelReserveLaps")]
    [InlineData("""{"type":"planner.settings","fuelReserveLaps":11}""", "fuelReserveLaps")]
    [InlineData("""{"type":"planner.settings","fuelReserveLaps":1.5}""", "fuelReserveLaps")]
    [InlineData("""{"type":"planner.settings","fuelHistorySource":"1"}""", "fuelHistorySource")]
    [InlineData("""{"type":"planner.settings","fuelHistorySource":"AllValidLaps, MatchingSessionType"}""", "fuelHistorySource")]
    [InlineData("""{"type":"planner.settings","fuelHistorySource":"matchingsessiontype"}""", "fuelHistorySource")]
    [InlineData("""{"type":"planner.settings","fuelReserveLaps":2,"fuelHistorySource":"Sometimes"}""", "fuelHistorySource")]
    [InlineData("""{"type":"planner.settings","warnOnRaceFormatMismatch":"yes"}""", "warnOnRaceFormatMismatch")]
    public void PlannerSettings_RejectBadValuesAndWriteNothing(string json, string expected)
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            // A valid field beside a bad one is not applied either.
            Assert.False(coordinator.Execute(Command(json), out string error));
            Assert.Contains(expected, error, StringComparison.Ordinal);
            Assert.Equal(1, runtime.Settings.SessionPlanner.FuelReserveLaps);
            Assert.Equal(FuelHistorySource.AllValidLaps, runtime.Settings.SessionPlanner.FuelHistorySource);
            Assert.True(runtime.Settings.SessionPlanner.WarnOnRaceFormatMismatch);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Theory]
    [InlineData("""{"type":"plan.create","fuelReserveLaps":1000000000}""", "fuelReserveLaps")]
    [InlineData("""{"type":"plan.create","fuelReserveLaps":-1}""", "fuelReserveLaps")]
    [InlineData("""{"type":"plan.create","fuelReserveLaps":1.5}""", "fuelReserveLaps")]
    [InlineData("""{"type":"plan.create","raceLengthFormat":"LapBased","raceLengthValue":2001}""", "at most 2000 laps")]
    [InlineData("""{"type":"plan.create","raceLengthFormat":"TimeBased","raceLengthValue":1801}""", "at most 1800 minutes")]
    [InlineData("""{"type":"plan.create","raceLengthFormat":"TimeBased","raceLengthValue":-5}""", "raceLengthValue")]
    [InlineData("""{"type":"plan.create","avgLapTimeSeconds":0.001}""", "avgLapTimeSeconds")]
    [InlineData("""{"type":"plan.create","avgLapTimeSeconds":100000}""", "avgLapTimeSeconds")]
    [InlineData("""{"type":"plan.create","fuelPerLapLiters":0}""", "fuelPerLapLiters")]
    [InlineData("""{"type":"plan.create","fuelPerLapLiters":5000}""", "fuelPerLapLiters")]
    [InlineData("""{"type":"plan.create","tankLimitLiters":0}""", "tankLimitLiters")]
    [InlineData("""{"type":"plan.create","tankLimitLiters":1000}""", "tankLimitLiters")]
    [InlineData("""{"type":"plan.create","virtualEnergyPercent":0}""", "virtualEnergyPercent")]
    [InlineData("""{"type":"plan.create","virtualEnergyPercent":75.5}""", "virtualEnergyPercent")]
    [InlineData("""{"type":"plan.create","kind":"daily"}""", "kind must be")]
    [InlineData("""{"type":"plan.create","kind":"1"}""", "kind must be")]
    public void PlanCreate_RefusesFiguresNoRaceCouldHave(string json, string expected)
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.False(coordinator.Execute(Command(json), out string error));
            Assert.Contains(expected, error, StringComparison.Ordinal);
            Assert.Empty(SessionPlanningProbe.For(runtime.DataRoot).Store.LoadAll());
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Theory]
    [InlineData("""{"fuelReserveLaps":1000000000}""", "fuelReserveLaps")]
    [InlineData("""{"raceLengthValue":100000}""", "at most 2000 laps")]
    // 2000 laps was a fine race by laps; as minutes it is not, so the new format is checked against it.
    [InlineData("""{"raceLengthFormat":"TimeBased","name":"Renamed"}""", "at most 1800 minutes")]
    [InlineData("""{"avgLapTimeSeconds":1,"name":"Renamed"}""", "avgLapTimeSeconds")]
    public void PlanUpdate_RefusesFiguresNoRaceCouldHaveAndChangesNothing(string patch, string expected)
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"plan.create","track":"Spa","name":"Spa","raceLengthFormat":"LapBased","raceLengthValue":2000}"""), out string createError), createError);
            SessionPlan created = Assert.Single(SessionPlanningProbe.For(runtime.DataRoot).Store.LoadAll());
            string json = $$"""{"type":"plan.update","planId":"{{created.Id}}",{{patch[1..]}}""";

            Assert.False(coordinator.Execute(Command(json), out string error));
            Assert.Contains(expected, error, StringComparison.Ordinal);
            // A later good patch saves the plan as it is in memory: nothing of the refused one rides along.
            Assert.True(coordinator.Execute(Command($$"""{"type":"plan.update","planId":"{{created.Id}}","notes":"later"}"""), out string notesError), notesError);
            SessionPlan stored = Assert.Single(SessionPlanningProbe.For(runtime.DataRoot).Store.LoadAll());
            Assert.Equal(("Spa", RaceLengthFormat.LapBased, 2000d), (stored.Name, stored.RaceLengthFormat, stored.RaceLengthValue));
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanCreateThenUpdate_PatchesNameAndPersistsAcrossReload()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(
                coordinator.Execute(Command("""{"type":"plan.create","game":"LMU","car":"963","track":"Spa"}"""), out string createError),
                createError);

            SessionPlanningProbe probe = SessionPlanningProbe.For(runtime.DataRoot);
            SessionPlan created = Assert.Single(probe.Store.LoadAll());
            // A blank name is the derived one (Track – Car), exactly what the dialog previewed.
            Assert.Equal("Spa – 963", created.Name);

            bool ok = coordinator.Execute(
                Command($$"""{"type":"plan.update","planId":"{{created.Id}}","name":"Race day"}"""),
                out string error);

            Assert.True(ok, error);
            SessionPlan updated = Assert.Single(probe.Store.LoadAll());
            Assert.Equal("Race day", updated.Name);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanUpdate_UnknownPlan_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"plan.update","planId":"does-not-exist","name":"x"}"""), out string error);
            Assert.False(ok);
            Assert.Equal("plan not found", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanUpdate_NoRecognizedFields_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"plan.create","game":"LMU","car":"963","track":"Spa"}"""), out _));
            SessionPlanningProbe probe = SessionPlanningProbe.For(runtime.DataRoot);
            SessionPlan created = Assert.Single(probe.Store.LoadAll());

            bool ok = coordinator.Execute(Command($$"""{"type":"plan.update","planId":"{{created.Id}}"}"""), out string error);
            Assert.False(ok);
            Assert.Equal("no recognized plan fields were provided", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanDelete_RemovesPlan()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"plan.create","game":"LMU","car":"963","track":"Spa"}"""), out _));
            SessionPlanningProbe probe = SessionPlanningProbe.For(runtime.DataRoot);
            SessionPlan created = Assert.Single(probe.Store.LoadAll());

            bool ok = coordinator.Execute(Command($$"""{"type":"plan.delete","planId":"{{created.Id}}"}"""), out string error);

            Assert.True(ok, error);
            Assert.Empty(probe.Store.LoadAll());
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanSetTarget_StoresADrivenLapAndRefusesOneThatWasNot()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            new LocalLapHistoryStore(Path.Combine(runtime.DataRoot, "lap-history")).Save(new LapHistorySession
            {
                Id = "practice-1",
                Kind = HistorySessionKind.Practice,
                StartedAt = DateTimeOffset.UtcNow.AddHours(-1),
                Context = new LapHistoryContext { Game = "LMU", TrackCourse = "Spa", CarModel = "963" },
                Laps =
                [
                    // Lap 2, the fastest, carries its line; a qualifying target can only be a lap with one.
                    new LapHistoryRecord { LapNumber = 1, IsValid = true, LapTimeSeconds = 124.0 },
                    new LapHistoryRecord { LapNumber = 2, IsValid = true, LapTimeSeconds = 124.9, ReferenceCurve = new LapReferenceCurve { PositionStep = 0.5, TimesSeconds = [0, 62, 124.9] } },
                    new LapHistoryRecord { LapNumber = 3, IsValid = true, LapTimeSeconds = 125.4 },
                ],
            });
            Assert.True(coordinator.Execute(Command("""{"type":"plan.create","game":"LMU","car":"963","track":"Spa"}"""), out _));
            SessionPlanningProbe probe = SessionPlanningProbe.For(runtime.DataRoot);
            string planId = Assert.Single(probe.Store.LoadAll()).Id;

            Assert.True(coordinator.Execute(Command($$"""{"type":"plan.setTarget","planId":"{{planId}}","kind":"Qualifying","scope":"Practice","statistic":"Fastest"}"""), out string error), error);
            Assert.True(coordinator.Execute(Command($$"""{"type":"plan.setTarget","planId":"{{planId}}","kind":"Race","scope":"Practice","statistic":"Custom","lapSessionId":"practice-1","lapNumber":3}"""), out error), error);
            Assert.False(coordinator.Execute(Command($$"""{"type":"plan.setTarget","planId":"{{planId}}","kind":"Race","scope":"Practice","statistic":"Custom","lapSessionId":"practice-1","lapNumber":9}"""), out error));
            Assert.Equal("no such lap for this car and track", error);
            // Lap 1 is faster but has only its time: no qualifying target, though the race may have it.
            Assert.False(coordinator.Execute(Command($$"""{"type":"plan.setTarget","planId":"{{planId}}","kind":"Qualifying","scope":"Practice","statistic":"Custom","lapSessionId":"practice-1","lapNumber":1}"""), out error));

            SessionPlan stored = Assert.Single(probe.Store.LoadAll());
            Assert.Equal(124.9, stored.TargetsFor(SegmentKind.Qualifying)?.LapTime?.LapTimeSeconds);
            Assert.Equal(3, stored.TargetsFor(SegmentKind.Race)?.LapTime?.LapNumber);

            Assert.True(coordinator.Execute(Command($$"""{"type":"plan.clearTarget","planId":"{{planId}}","kind":"Race"}"""), out error), error);
            Assert.Null(Assert.Single(probe.Store.LoadAll()).TargetsFor(SegmentKind.Race)?.LapTime);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanArm_SecondPlan_ReturnsClearError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"plan.create","game":"LMU","car":"963","track":"Spa","name":"First"}"""), out _));
            Assert.True(coordinator.Execute(Command("""{"type":"plan.create","game":"LMU","car":"963","track":"Spa","name":"Second"}"""), out _));

            SessionPlanningProbe probe = SessionPlanningProbe.For(runtime.DataRoot);
            SessionPlan first = probe.Store.LoadAll().Single(plan => plan.Name == "First");
            SessionPlan second = probe.Store.LoadAll().Single(plan => plan.Name == "Second");

            Assert.True(coordinator.Execute(Command($$"""{"type":"plan.arm","planId":"{{first.Id}}"}"""), out string firstError), firstError);

            bool ok = coordinator.Execute(Command($$"""{"type":"plan.arm","planId":"{{second.Id}}"}"""), out string error);

            Assert.False(ok);
            Assert.Contains("already active", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanDisarm_DeclinesTheArmedPlan_SoTheNextFrameDoesNotArmItAgain()
    {
        string dataRoot = NewTempDataRoot();
        try
        {
            DesktopRuntime runtime = new(dataRoot, PresetRoot);
            SessionPlannerService planner = new(new LocalSessionPlanStore(Path.Combine(dataRoot, "session-plans")));
            RuntimeCoordinator coordinator = new(runtime, planner: planner);
            SessionPlan plan = planner.CreatePlan(new CreatePlanRequest { Car = "Hypercar Porsche", Track = "Spa" });
            TelemetryFrame atSpa = new()
            {
                Session = new SessionInfo { Track = "Spa", Car = "Porsche 963 #6", CarClass = "Hypercar", CarType = "Porsche 963" },
            };
            planner.Ingest(atSpa);
            Assert.Equal(PlanStatus.Armed, plan.Status);

            Assert.True(coordinator.Execute(Command($$"""{"type":"plan.disarm","planId":"{{plan.Id}}"}"""), out string error), error);
            planner.Ingest(atSpa);

            Assert.Equal(PlanStatus.Draft, plan.Status);
            Assert.Null(planner.ActivePlan);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanArm_FollowsADeclinedDraft_AndTheGameKeepsIt()
    {
        string dataRoot = NewTempDataRoot();
        try
        {
            DesktopRuntime runtime = new(dataRoot, PresetRoot);
            SessionPlannerService planner = new(new LocalSessionPlanStore(Path.Combine(dataRoot, "session-plans")));
            RuntimeCoordinator coordinator = new(runtime, planner: planner);
            SessionPlan plan = planner.CreatePlan(new CreatePlanRequest { Car = "Hypercar Porsche", Track = "Spa" });
            TelemetryFrame atSpa = new()
            {
                Session = new SessionInfo { Track = "Spa", Car = "Porsche 963 #6", CarClass = "Hypercar", CarType = "Porsche 963" },
            };
            planner.Ingest(atSpa);
            Assert.True(coordinator.Execute(Command($$"""{"type":"plan.disarm","planId":"{{plan.Id}}"}"""), out string declineError), declineError);

            Assert.True(coordinator.Execute(Command($$"""{"type":"plan.arm","planId":"{{plan.Id}}"}"""), out string error), error);
            planner.Ingest(atSpa);

            Assert.Equal(PlanStatus.Armed, plan.Status);
            Assert.Same(plan, planner.ActivePlan);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void PlanStart_UnknownKind_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"plan.create","game":"LMU","car":"963","track":"Spa"}"""), out _));
            SessionPlanningProbe probe = SessionPlanningProbe.For(runtime.DataRoot);
            SessionPlan created = Assert.Single(probe.Store.LoadAll());

            bool ok = coordinator.Execute(Command($$"""{"type":"plan.start","planId":"{{created.Id}}","kind":"endurance"}"""), out string error);
            Assert.False(ok);
            Assert.Contains("unknown segment kind", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void AnalysisFilter_NoRecognizedFields_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"analysis.filter"}"""), out string error);
            Assert.False(ok);
            Assert.Equal("no recognized filter fields were provided", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void AnalysisSelectSession_UnknownId_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"analysis.selectSession","sessionId":"does-not-exist"}"""), out string error);
            Assert.False(ok);
            Assert.Equal("session not found", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Theory]
    [InlineData("""{"type":"analysis.setRunSetup","outing":1,"setupId":5}""", "setupId must be a string or null")]
    [InlineData("""{"type":"analysis.setRunSetup","setupId":"file-a"}""", "outing must be a number")]
    [InlineData("""{"type":"analysis.setRunSetup","outing":1,"setupId":null}""", "no session is open")]
    public void AnalysisSetRunSetup_RefusesWhatThePageCouldNeverSend(string command, string expected)
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.False(coordinator.Execute(Command(command), out string error));
            Assert.Equal(expected, error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Theory]
    [InlineData("""{"type":"setups.tag","category":"Race","conditions":null,"style":null}""", "setupId is required")]
    [InlineData("""{"type":"setups.tag","setupId":"file-a","conditions":null,"style":null}""", "category must be Race, Quali or null")]
    [InlineData("""{"type":"setups.tag","setupId":"file-a","category":"race","conditions":null,"style":null}""", "category must be Race, Quali or null")]
    [InlineData("""{"type":"setups.tag","setupId":"file-a","category":"Race","conditions":"Damp","style":null}""", "conditions must be Dry, Wet or null")]
    [InlineData("""{"type":"setups.tag","setupId":"file-a","category":"Race","conditions":null,"style":"Wet"}""", "style must be Esport, Safe or null")]
    [InlineData("""{"type":"setups.untag"}""", "setupId is required")]
    [InlineData("""{"type":"setups.save","setupId":"file-a","basedOn":"setup-1","values":[]}""", "values must be a list of changed values")]
    [InlineData("""{"type":"setups.save","setupId":"file-a","basedOn":"setup-1","values":[{"section":"FRONTLEFT","key":"CamberSetting","step":-1,"display":"P1"}]}""", "each value needs a section, a key, a step of 0 or more and a display")]
    [InlineData("""{"type":"setups.save","setupId":"file-a","basedOn":"setup-1","values":[{"section":"FRONTLEFT","key":"CamberSetting","step":3}]}""", "each value needs a section, a key, a step of 0 or more and a display")]
    [InlineData("""{"type":"setups.save","setupId":"file-a","values":[{"section":"FRONTLEFT","key":"CamberSetting","step":3,"display":"P3"}]}""", "basedOn is required")]
    [InlineData("""{"type":"setups.newVariant","setupId":"file-a","conditions":"Wet","style":null}""", "style must be Esport or Safe")]
    [InlineData("""{"type":"setups.newVariant","setupId":"file-a","style":"Safe"}""", "conditions must be Dry or Wet")]
    [InlineData("""{"type":"setups.restore"}""", "setupId is required")]
    [InlineData("""{"type":"setups.import","reviewId":"r1","files":[{"key":"0"}]}""", "each file needs its key and a track")]
    [InlineData("""{"type":"setups.import","files":[{"key":"0","track":"Spa"}]}""", "reviewId is required")]
    public void SetupsTag_RefusesWhatThePageCouldNeverSend(string command, string expected)
    {
        string dataRoot = NewTempDataRoot();
        try
        {
            // Every case is refused before the library looks at any setup folder.
            SetupLibrary setups = new(
                new LeMansUltimateGameProvider(),
                new LocalSetupSnapshotStore(Path.Combine(dataRoot, "setup-snapshots")),
                tags: new SetupTags(Path.Combine(dataRoot, "setup-tags.json")));
            RuntimeCoordinator coordinator = new(new DesktopRuntime(dataRoot, PresetRoot), setups: setups);

            Assert.False(coordinator.Execute(Command(command), out string error));
            Assert.Equal(expected, error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void AnalysisSelectLap_InvalidRole_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"analysis.selectLap","role":"tertiary","lapNumber":1}"""), out string error);
            Assert.False(ok);
            Assert.Equal("role must be 'primary' or 'comparison'", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void AnalysisSelectPrimaryLap_ResolvesFromOpenSessionAndSurvivesSessionSwitch()
    {
        FakeLapHistoryStore history = new();
        history.Add(FakeLapHistoryStore.Session("session-a", "UnitTestGame", "UnitTestTrack", "UnitTestCar", lapNumber: 1, lapTimeSeconds: 120));
        history.Add(FakeLapHistoryStore.Session("session-b", "UnitTestGame", "UnitTestTrack", "UnitTestCar", lapNumber: 1, lapTimeSeconds: 118));

        AnalysisController analysis = new(new LapCorpusBrowser(history, new FakeLapTraceStore()));
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot, analysis: analysis);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"analysis.selectSession","sessionId":"session-a"}"""), out string selectAError), selectAError);
            Assert.True(coordinator.Execute(Command("""{"type":"analysis.selectLap","role":"primary","lapNumber":1}"""), out string primaryError), primaryError);

            // Cross-session comparison (spec: compare tonight's lap against a different session's
            // best): switching the open session must not clear the already-picked primary lap.
            Assert.True(coordinator.Execute(Command("""{"type":"analysis.selectSession","sessionId":"session-b"}"""), out string selectBError), selectBError);
            Assert.True(coordinator.Execute(Command("""{"type":"analysis.selectLap","role":"comparison","lapNumber":1}"""), out string comparisonError), comparisonError);

            AnalysisState state = analysis.State();
            Assert.NotNull(state.Primary);
            Assert.Equal("session-a", state.Primary!.SessionId);
            Assert.NotNull(state.Comparison);
            Assert.Equal("session-b", state.Comparison!.SessionId);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void LapNotes_RoundTripThroughTheCommandSurfaceSignedWithTheDriverName()
    {
        FakeLapHistoryStore history = new();
        history.Add(FakeLapHistoryStore.Session("session-a", "UnitTestGame", "UnitTestTrack", "UnitTestCar", lapNumber: 5, lapTimeSeconds: 120));
        string notesPath = Path.Combine(NewTempDataRoot(), "lap-notes.json");
        LapCorpusBrowser browser = new(history, new FakeLapTraceStore(), new LapNotes(notesPath));
        AnalysisController analysis = new(browser);
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot, analysis: analysis);
        try
        {
            runtime.Settings.DriverName = "Alex";
            Assert.True(coordinator.Execute(Command("""{"type":"lap.note.add","sessionId":"session-a","lapNumber":5,"distanceMeters":3200,"text":"Lift earlier into C3"}"""), out string addError), addError);
            CorpusLapNote note = Assert.Single(browser.Find("session-a", 5)?.Notes ?? []);
            Assert.Equal("Alex", note.Author);
            Assert.Equal(3200, note.DistanceMeters);

            string update = JsonSerializer.Serialize(new { type = "lap.note.update", sessionId = "session-a", lapNumber = 5, noteId = note.Id, text = "Lift into C3" });
            Assert.True(coordinator.Execute(Command(update), out string updateError), updateError);
            Assert.Equal("Lift into C3", Assert.Single(browser.Find("session-a", 5)?.Notes ?? []).Text);

            string delete = JsonSerializer.Serialize(new { type = "lap.note.delete", sessionId = "session-a", lapNumber = 5, noteId = note.Id });
            Assert.True(coordinator.Execute(Command(delete), out string deleteError), deleteError);
            Assert.Empty(browser.Find("session-a", 5)?.Notes ?? []);
        }
        finally
        {
            Cleanup(dataRoot);
            Cleanup(Path.GetDirectoryName(notesPath) ?? notesPath);
        }
    }

    [Theory]
    [InlineData("""{"type":"lap.note.add","lapNumber":5,"distanceMeters":10,"text":"x"}""", "sessionId is required")]
    [InlineData("""{"type":"lap.note.add","sessionId":"session-a","lapNumber":"5","distanceMeters":10,"text":"x"}""", "lapNumber must be a number")]
    [InlineData("""{"type":"lap.note.add","sessionId":"session-a","lapNumber":5,"text":"x"}""", "distanceMeters must be a number")]
    [InlineData("""{"type":"lap.note.add","sessionId":"session-a","lapNumber":5,"distanceMeters":10}""", "text is required")]
    [InlineData("""{"type":"lap.note.add","sessionId":"session-a","lapNumber":5,"distanceMeters":10,"text":" "}""", "Write something first.")]
    [InlineData("""{"type":"lap.note.add","sessionId":"session-a","lapNumber":7,"distanceMeters":10,"text":"x"}""", "no such lap")]
    [InlineData("""{"type":"lap.note.update","sessionId":"session-a","lapNumber":5,"text":"x"}""", "noteId is required")]
    [InlineData("""{"type":"lap.note.update","sessionId":"session-a","lapNumber":5,"noteId":"nope","text":"x"}""", "no such note on that lap")]
    [InlineData("""{"type":"lap.note.delete","sessionId":"session-a","lapNumber":5,"noteId":"nope"}""", "no such note on that lap")]
    public void LapNotes_RefuseWhatThePageCouldNeverSend(string command, string expected)
    {
        FakeLapHistoryStore history = new();
        history.Add(FakeLapHistoryStore.Session("session-a", "UnitTestGame", "UnitTestTrack", "UnitTestCar", lapNumber: 5, lapTimeSeconds: 120));
        string notesRoot = NewTempDataRoot();
        AnalysisController analysis = new(new LapCorpusBrowser(history, new FakeLapTraceStore(), new LapNotes(Path.Combine(notesRoot, "lap-notes.json"))));
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot, analysis: analysis);
        try
        {
            Assert.False(coordinator.Execute(Command(command), out string error));
            Assert.Equal(expected, error);
        }
        finally
        {
            Cleanup(dataRoot);
            Cleanup(notesRoot);
        }
    }

    [Fact]
    public void DiagnosticsSetLogLevel_UnknownLevel_ReturnsError()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"diagnostics.setLogLevel","level":"verbose"}"""), out string error);
            Assert.False(ok);
            Assert.Contains("unknown log level", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void DiagnosticsSetLogLevel_Valid_UpdatesLiveLogStore()
    {
        LiveLogStore diagnosticsLog = new();
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot, diagnosticsLog: diagnosticsLog);
        try
        {
            bool ok = coordinator.Execute(Command("""{"type":"diagnostics.setLogLevel","level":"warn"}"""), out string error);

            Assert.True(ok, error);
            Assert.Equal(LogLevel.Warn, diagnosticsLog.MinimumLevel);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void CompareReadings_RefuseAnUnknownReadingAndAnEmptyHud()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.False(coordinator.Execute(Command("""{"type":"compare.readings","panelIds":["boost"],"showDelta":true}"""), out string unknown));
            Assert.Equal("unknown reading: boost", unknown);
            Assert.False(coordinator.Execute(Command("""{"type":"compare.readings","panelIds":[],"showDelta":false}"""), out string empty));
            Assert.Equal("Keep at least one reading on the HUD.", empty);

            Assert.True(coordinator.Execute(Command("""{"type":"compare.readings","panelIds":["steering","brake"],"showDelta":false}"""), out string error), error);
            Assert.Equal(["steering", "brake"], runtime.Settings.LiveCompare.PanelIds);
            Assert.False(runtime.Settings.LiveCompare.ShowDelta);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void CompareRange_IsSavedAndReachesTheHudAtOnce_AndAnOutOfRangeWindowIsRefused()
    {
        string dataRoot = NewTempDataRoot();
        DesktopRuntime runtime = new DesktopRuntime(dataRoot, PresetRoot);
        LiveCompareService liveCompare = new LiveCompareService(
            new LapCorpusBrowser(new LocalLapHistoryStore(Path.Combine(dataRoot, "lap-history")), new LocalLapTraceStore(Path.Combine(dataRoot, "lap-traces"))));
        RuntimeCoordinator coordinator = new RuntimeCoordinator(runtime, liveCompare: liveCompare);
        try
        {
            Assert.True(coordinator.Execute(Command("""{"type":"compare.range","metersBehind":100,"metersAhead":1000}"""), out string error), error);
            Assert.Equal((100d, 1000d), (runtime.Settings.LiveCompare.MetersBehind, runtime.Settings.LiveCompare.MetersAhead));
            Assert.Equal((100d, 1000d), (liveCompare.Controller.MetersBehind, liveCompare.Controller.MetersAhead));

            Assert.False(coordinator.Execute(Command("""{"type":"compare.range","metersBehind":100,"metersAhead":50000}"""), out string tooFar));
            Assert.Equal("metersAhead must be between 100 and 2000", tooFar);
            Assert.False(coordinator.Execute(Command("""{"type":"compare.range","metersBehind":-5,"metersAhead":600}"""), out string negative));
            Assert.Equal("metersBehind must be between 50 and 1000", negative);
            Assert.False(coordinator.Execute(Command("""{"type":"compare.range","metersAhead":600}"""), out string missing));
            Assert.Equal("metersBehind and metersAhead are required", missing);
            Assert.Equal(1000d, liveCompare.Controller.MetersAhead);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void CompareRange_AHandEditedRangeIsHeldToBoundsSoThePickersStillWork()
    {
        string dataRoot = NewTempDataRoot();
        DesktopRuntime runtime = new DesktopRuntime(dataRoot, PresetRoot);
        LiveCompareService liveCompare = new LiveCompareService(
            new LapCorpusBrowser(new LocalLapHistoryStore(Path.Combine(dataRoot, "lap-history")), new LocalLapTraceStore(Path.Combine(dataRoot, "lap-traces"))));
        RuntimeCoordinator coordinator = new RuntimeCoordinator(runtime, liveCompare: liveCompare);
        try
        {
            runtime.Settings.LiveCompare.MetersBehind = 10;
            runtime.Settings.LiveCompare.MetersAhead = 3000;
            liveCompare.Configure(runtime.Settings.LiveCompare);

            Assert.Equal((50d, 2000d), (liveCompare.Controller.MetersBehind, liveCompare.Controller.MetersAhead));
            // The page sends back what it shows, changing one side: accepted.
            Assert.True(coordinator.Execute(Command("""{"type":"compare.range","metersBehind":200,"metersAhead":2000}"""), out string error), error);
            Assert.Equal((200d, 2000d), (runtime.Settings.LiveCompare.MetersBehind, runtime.Settings.LiveCompare.MetersAhead));
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void CompareHudLayout_RemembersAWindowPerMonitor()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(
                Command("""{"type":"compare.hud.layout","windowId":"brake","screen":{"x":0,"y":0,"width":2560,"height":1440},"x":40,"y":60,"width":400,"height":170}"""),
                out string error);

            Assert.True(ok, error);
            HudWindowLayout layout = Assert.Single(runtime.Settings.LiveCompare.Layouts);
            Assert.Equal(HudLayoutStore.KeyFor("brake", new HudScreen(0, 0, 2560, 1440)), layout.Key);
            Assert.Equal((40, 60, 400, 170), (layout.X, layout.Y, layout.Width, layout.Height));
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void CompareHudToggle_NeedsALapToTrainAgainst()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.False(coordinator.Execute(Command("""{"type":"compare.hud.toggle"}"""), out string error));
            Assert.Equal("Pick a lap to train against first.", error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void CompareHudArrange_NeedsToSayWhichWay()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.False(coordinator.Execute(Command("""{"type":"compare.hud.arrange"}"""), out string missing));
            Assert.Equal("arranging is required", missing);
            Assert.True(coordinator.Execute(Command("""{"type":"compare.hud.arrange","arranging":true}"""), out string error), error);
            Assert.True(coordinator.Execute(Command("""{"type":"compare.hud.arrange","arranging":false}"""), out error), error);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Theory]
    [InlineData("""{"type":"firstRun.complete","driverName":"   ","driverNumber":"7"}""")]
    [InlineData("""{"type":"firstRun.complete","driverName":"your name","driverNumber":"7"}""")]
    [InlineData("""{"type":"firstRun.complete","driverName":"Ada","driverNumber":"7a"}""")]
    [InlineData("""{"type":"firstRun.complete","driverName":"Ada","driverNumber":"1234"}""")]
    public void FirstRunComplete_RejectsAPlaceholderNameOrABadNumber(string json)
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            Assert.False(coordinator.Execute(Command(json), out string error));
            Assert.NotEmpty(error);
            Assert.False(runtime.Settings.FirstRunDone);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void FirstRunComplete_SavesTheDriverAndIsDone()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            bool ok = coordinator.Execute(
                Command("""{"type":"firstRun.complete","driverName":"  Ada Lovelace ","driverNumber":"07"}"""),
                out string error);

            Assert.True(ok, error);
            DesktopRuntime reloaded = new(dataRoot, PresetRoot);
            Assert.Equal("Ada Lovelace", reloaded.Settings.DriverName);
            Assert.Equal("07", reloaded.Settings.DriverNumber);
            Assert.True(reloaded.Settings.FirstRunDone);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void GameSetFolder_RejectsAFolderThatIsNotAnInstall()
    {
        RuntimeCoordinator coordinator = NewCoordinator(out DesktopRuntime runtime, out string dataRoot);
        try
        {
            string json = JsonSerializer.Serialize(new { type = "game.setFolder", folder = dataRoot });
            Assert.False(coordinator.Execute(Command(json), out string error));
            Assert.Equal("That folder isn't a Le Mans Ultimate install.", error);
            Assert.Null(runtime.Settings.GameFolder);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    [Fact]
    public void GameSetFolder_PointsSetupsAtTheChosenInstallAndNullFindsItAgain()
    {
        string dataRoot = NewTempDataRoot();
        try
        {
            DesktopRuntime runtime = new(dataRoot, PresetRoot);
            LeMansUltimateGameProvider provider = new();
            GameFolder gameFolder = new(provider);
            RuntimeCoordinator coordinator = new(runtime, gameFolder: gameFolder);
            string install = Path.Combine(dataRoot, "Le Mans Ultimate");
            string track = Path.Combine(install, LmuSetupRepository.SetupsSubPath, "Spa");
            Directory.CreateDirectory(track);
            File.WriteAllText(Path.Combine(track, "Quali.svm"), "");

            string chose = JsonSerializer.Serialize(new { type = "game.setFolder", folder = install });
            Assert.True(coordinator.Execute(Command(chose), out string error), error);

            Assert.Equal(install, new DesktopRuntime(dataRoot, PresetRoot).Settings.GameFolder);
            Assert.Equal(Path.Combine(install, LmuSetupRepository.SetupsSubPath), provider.Setups?.WatchRoot);
            if (gameFolder.Summary() is { } summary)
            {
                Assert.Equal(new GameFolderSummary(install, Chosen: true, Found: true, SetupCount: 1, ResultsCount: 0), summary);
            }

            Assert.True(coordinator.Execute(Command("""{"type":"game.setFolder","folder":null}"""), out error), error);
            Assert.Null(runtime.Settings.GameFolder);
            Assert.Null(provider.ChosenFolder);
            Assert.NotEqual(Path.Combine(install, LmuSetupRepository.SetupsSubPath), provider.Setups?.WatchRoot);
        }
        finally
        {
            Cleanup(dataRoot);
        }
    }

    private static JsonElement Command(string json) => JsonDocument.Parse(json).RootElement;

    private static RuntimeCoordinator NewCoordinator(
        out DesktopRuntime runtime,
        out string dataRoot,
        AnalysisController? analysis = null,
        LiveLogStore? diagnosticsLog = null)
    {
        dataRoot = NewTempDataRoot();
        runtime = new DesktopRuntime(dataRoot, PresetRoot);
        return new RuntimeCoordinator(runtime, planner: null, analysis: analysis, diagnosticsLog: diagnosticsLog);
    }

    private static void Cleanup(string dataRoot)
    {
        if (Directory.Exists(dataRoot))
        {
            Directory.Delete(dataRoot, recursive: true);
        }
    }

    private static string PresetRoot => Path.Combine(RepoRoot, "app", "Sprint.Desktop.Host", "presets");

    private static string NewTempDataRoot()
    {
        string dir = Path.Combine(Path.GetTempPath(), "Sprint.Desktop.Host.Tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }

    private static string RepoRoot
    {
        get
        {
            for (DirectoryInfo? dir = new(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
            {
                if (Directory.Exists(Path.Combine(dir.FullName, "app", "Sprint.Desktop.Host", "presets")))
                {
                    return dir.FullName;
                }
            }

            throw new DirectoryNotFoundException("Could not find repository root containing app/Sprint.Desktop.Host/presets.");
        }
    }

    /// <summary>
    /// Reads back what a plan command actually persisted. The coordinator under test builds its
    /// own default <see cref="SessionPlannerService"/> rooted at <c>runtime.DataRoot/session-plans</c>
    /// (see <see cref="RuntimeCoordinator"/>'s constructor) when no planner is supplied — this
    /// points a second, independent store at that same directory, exactly like
    /// <c>Sprint.Desktop.Host</c>'s <c>Program.cs</c> reads <c>plans</c> for <c>/api/state</c>.
    /// </summary>
    private sealed class SessionPlanningProbe
    {
        public required LocalSessionPlanStore Store { get; init; }

        public static SessionPlanningProbe For(string dataRoot) =>
            new() { Store = new LocalSessionPlanStore(Path.Combine(dataRoot, "session-plans")) };
    }

    private sealed class FakeLapHistoryStore : ILapHistoryStore
    {
        private readonly List<LapHistorySession> _sessions = [];

        public void Add(LapHistorySession session) => this._sessions.Add(session);

        public IReadOnlyList<LapHistorySession> LoadAll() => this._sessions;

        public void Save(LapHistorySession session)
        {
            this._sessions.RemoveAll(existing => existing.Id == session.Id);
            this._sessions.Add(session);
        }

        public void Delete(string sessionId) => this._sessions.RemoveAll(session => session.Id == sessionId);

        public static LapHistorySession Session(string id, string game, string track, string car, int lapNumber, double lapTimeSeconds) => new()
        {
            Id = id,
            Context = new LapHistoryContext { Game = game, TrackCourse = track, CarModel = car },
            Kind = HistorySessionKind.Practice,
            Origin = LapHistoryOrigin.Recorded,
            StartedAt = DateTimeOffset.UtcNow,
            Laps = [new LapHistoryRecord { LapNumber = lapNumber, IsValid = true, LapTimeSeconds = lapTimeSeconds }],
        };
    }

    private sealed class FakeLapTraceStore : ILapTraceStore
    {
        public void Save(string traceId, LapChannelTrace trace)
        {
        }

        public LapChannelTrace? Load(string traceId) => null;

        public void Delete(string traceId)
        {
        }

        public IReadOnlyList<LapTraceInfo> List() => [];
    }
}
