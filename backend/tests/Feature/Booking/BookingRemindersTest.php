<?php

namespace Tests\Feature\Booking;

use App\Enums\BookingStatus;
use App\Models\Booking;
use App\Notifications\BookingNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class BookingRemindersTest extends TestCase
{
    use BuildsBookingScenario, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedSettings();
        Notification::fake();
    }

    private function bookingOn(string $date, ?int $cleanerId = null): Booking
    {
        $service = $this->makeService();
        $customer = $this->makeCustomerWithAddress();

        return Booking::factory()->create([
            'customer_id' => $customer->id,
            'service_id' => $service->id,
            'cleaner_id' => $cleanerId,
            'address_id' => $customer->addresses->first()->id,
            'scheduled_date' => $date,
            'start_time' => '10:00',
            'end_time' => '12:00',
            'duration_hours' => 2,
            'status' => BookingStatus::Confirmed,
            'reminder_sent_at' => null,
            'morning_reminder_sent_at' => null,
        ]);
    }

    public function test_a_three_day_reminder_is_sent_once(): void
    {
        $booking = $this->bookingOn(today()->addDays(3)->toDateString());

        $this->artisan('bookings:send-reminders')->assertSuccessful();

        Notification::assertSentTo(
            $booking->customer->user,
            BookingNotification::class,
            fn ($n) => $n->event === 'booking_three_day_reminder',
        );
        $this->assertNotNull($booking->refresh()->reminder_sent_at);

        // Running again must not resend.
        Notification::fake();
        $this->artisan('bookings:send-reminders')->assertSuccessful();
        Notification::assertNothingSentTo($booking->customer->user);
    }

    public function test_the_morning_of_email_introduces_the_cleaner(): void
    {
        $service = $this->makeService();
        $cleaner = $this->makeCleaner($service);
        $booking = $this->bookingOn(today()->toDateString(), $cleaner->id);

        $this->artisan('bookings:send-reminders')->assertSuccessful();

        Notification::assertSentTo(
            $booking->customer->user,
            BookingNotification::class,
            fn ($n) => $n->event === 'booking_morning',
        );
        // The assigned cleaner also gets a job reminder.
        Notification::assertSentTo(
            $cleaner->user,
            BookingNotification::class,
            fn ($n) => $n->event === 'job_reminder',
        );
        $this->assertNotNull($booking->refresh()->morning_reminder_sent_at);
    }

    public function test_cancelled_bookings_are_not_reminded(): void
    {
        $booking = $this->bookingOn(today()->addDays(3)->toDateString());
        $booking->update(['status' => BookingStatus::Cancelled]);

        $this->artisan('bookings:send-reminders')->assertSuccessful();

        Notification::assertNothingSentTo($booking->customer->user);
        $this->assertNull($booking->refresh()->reminder_sent_at);
    }
}
