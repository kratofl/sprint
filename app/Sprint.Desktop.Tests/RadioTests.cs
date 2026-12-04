using Sprint.Desktop.Features.Input;
using Sprint.Desktop.Features.Peer;
using Xunit;

namespace Sprint.Desktop.Tests;

/// <summary>The engineer's radio apart from the link: what is sent again, what shows on the wheel and what a press marks seen.</summary>
public sealed class RadioTests
{
    private static readonly DateTimeOffset T0 = new(2026, 11, 15, 14, 0, 0, TimeSpan.Zero);

    [Fact]
    public void AMessageIsSentAgainUntilItsEndIsKnownOrTheEngineerGivesUp()
    {
        RadioOutbox outbox = new();
        RadioSent box = outbox.Add("Box now", null, null, T0);
        Assert.Single(outbox.Due(T0));
        Assert.Empty(outbox.Due(T0 + TimeSpan.FromMilliseconds(100)));
        Assert.Single(outbox.Due(T0 + RadioRules.Resend));

        outbox.Answer(box.Id, RadioDelivery.OnWheel);
        Assert.Single(outbox.Due(T0 + (RadioRules.Resend * 2)));
        outbox.Answer(box.Id, RadioDelivery.Seen);
        outbox.Answer(box.Id, RadioDelivery.OnWheel);
        Assert.Equal(RadioDelivery.Seen, Assert.Single(outbox.Sent).Delivery);
        Assert.Empty(outbox.Due(T0 + (RadioRules.Resend * 3)));

        outbox.Add("Push", null, null, T0);
        Assert.Empty(outbox.Due(T0 + RadioRules.GiveUp + TimeSpan.FromSeconds(1)));
    }

    [Fact]
    public void TheNewestMessageShowsUntilAPressOrItsTimeIsUpAndAPressMarksTheOlderOnesSeenToo()
    {
        RadioInbox inbox = new();
        Assert.Equal(RadioDelivery.OnWheel, inbox.Receive(1, "Save fuel", null, null, T0));
        Assert.Equal(RadioDelivery.OnWheel, inbox.Receive(2, "Box now", null, null, T0 + TimeSpan.FromSeconds(1)));
        Assert.Equal("Box now", inbox.Showing(T0 + TimeSpan.FromSeconds(2))?.Text);
        Assert.Equal(RadioDelivery.Unanswered, inbox.Receive(1, "Save fuel", null, null, T0 + TimeSpan.FromSeconds(2)));

        Assert.Equal([2L, 1L], inbox.Acknowledge(T0 + TimeSpan.FromSeconds(3)));
        Assert.Null(inbox.Showing(T0 + TimeSpan.FromSeconds(3)));
        Assert.Equal(RadioDelivery.Seen, inbox.Receive(1, "Save fuel", null, null, T0 + TimeSpan.FromSeconds(4)));
        Assert.Empty(inbox.Acknowledge(T0 + TimeSpan.FromSeconds(4)));

        inbox.Receive(3, "Push", null, null, T0 + TimeSpan.FromSeconds(10));
        Assert.Null(inbox.Showing(T0 + TimeSpan.FromSeconds(10) + RadioRules.OnWheel));
        Assert.Empty(inbox.Acknowledge(T0 + TimeSpan.FromSeconds(10) + RadioRules.OnWheel));
    }

    [Fact]
    public void WhatArrivesIsCheckedLikeWhatIsSentAndTheNewestTargetCounts()
    {
        RadioInbox inbox = new();
        Assert.Null(inbox.Receive(1, "two\nlines", null, null, T0));
        Assert.Null(inbox.Receive(2, "Target", double.NaN, null, T0));
        Assert.Empty(inbox.Received);

        inbox.Receive(3, "Target lap 2:05.0", 125.0, null, T0);
        inbox.Receive(4, "Push", null, null, T0);
        Assert.Equal(125.0, inbox.TargetLapSeconds);
        inbox.Receive(5, "Target lap 2:04.5", 124.5, null, T0);
        Assert.Equal(124.5, inbox.TargetLapSeconds);
    }

    [Fact]
    public void AFuelTargetIsCheckedLikeTheTargetLapAndTheNewestOneCountsOnItsOwn()
    {
        RadioInbox inbox = new();
        Assert.Null(inbox.Receive(1, "Target fuel", null, 0.05, T0));
        Assert.Null(inbox.Receive(2, "Target fuel", null, double.PositiveInfinity, T0));
        Assert.Empty(inbox.Received);

        inbox.Receive(3, "Target fuel 3.40 L/lap", null, 3.4, T0);
        inbox.Receive(4, "Target lap 2:04.5", 124.5, null, T0);
        Assert.Equal(3.4, inbox.TargetFuelPerLapLiters);
        inbox.Receive(5, "Target fuel 3.30 L/lap", null, 3.3, T0);
        Assert.Equal(3.3, inbox.TargetFuelPerLapLiters);
        Assert.Equal(124.5, inbox.TargetLapSeconds);
    }

    [Fact]
    public void ATargetStillStandsAfterItsMessageDropsOffTheList()
    {
        RadioInbox inbox = new();
        inbox.Receive(1, "Target lap 2:04.5", 124.5, null, T0);
        inbox.Receive(2, "Target fuel 3.40 L/lap", null, 3.4, T0);
        for (int id = 3; id < 3 + RadioRules.Kept; id++)
        {
            inbox.Receive(id, "Push", null, null, T0);
        }

        Assert.DoesNotContain(inbox.Received, message => message.TargetLapSeconds is not null || message.TargetFuelPerLapLiters is not null);
        Assert.Equal(124.5, inbox.TargetLapSeconds);
        Assert.Equal(3.4, inbox.TargetFuelPerLapLiters);
    }

    [Fact]
    public void ALateResendOfAnOlderTargetDoesNotReplaceANewerOne()
    {
        RadioInbox inbox = new();
        inbox.Receive(2, "Target lap 2:04.5", 124.5, null, T0);
        inbox.Receive(4, "Target fuel 3.30 L/lap", null, 3.3, T0);

        // Lost the first time and sent again after the newer ones arrived.
        inbox.Receive(1, "Target lap 2:05.0", 125.0, null, T0 + RadioRules.Resend);
        inbox.Receive(3, "Target fuel 3.40 L/lap", null, 3.4, T0 + RadioRules.Resend);

        Assert.Equal(124.5, inbox.TargetLapSeconds);
        Assert.Equal(3.3, inbox.TargetFuelPerLapLiters);
    }

    [Theory]
    [InlineData("button:3", "dash.page.next", true)]
    [InlineData("button:3", null, true)]
    [InlineData("button:3", SprintCommands.Acknowledge, false)]
    [InlineData("button:3", SprintCommands.MarkSpot, false)]
    [InlineData("encoder:2+", "dash.page.next", false)]
    public void AMessageOnTheWheelTakesAnyButtonButAckAndMarkThisSpot(string input, string? bound, bool taken) =>
        Assert.Equal(taken, RadioRules.TakesPress(input, bound));

    [Theory]
    [InlineData(124.5, "2:04.5")]
    [InlineData(59.96, "1:00.0")]
    [InlineData(58.34, "58.3")]
    public void ALapTimeReadsTheWayTheRadioWritesIt(double seconds, string expected) => Assert.Equal(expected, RadioRules.FormatLap(seconds));
}
