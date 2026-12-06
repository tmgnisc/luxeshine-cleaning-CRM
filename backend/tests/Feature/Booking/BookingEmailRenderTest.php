<?php

namespace Tests\Feature\Booking;

use App\Enums\BookingStatus;
use App\Models\Booking;
use App\Models\User;
use App\Notifications\BookingNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Mail\Markdown;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class BookingEmailRenderTest extends TestCase
{
    use BuildsBookingScenario, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedSettings();
    }

    private function render(Booking $booking, string $event, User $notifiable): string
    {
        $message = (new BookingNotification($booking, $event))->toMail($notifiable);

        return (string) app(Markdown::class)->render($message->markdown, $message->viewData);
    }

    private function bookingWithCleaner(): Booking
    {
        $service = $this->makeService(['name' => 'Deep Clean']);
        $cleaner = $this->makeCleaner($service, ['bio' => 'Ten years of sparkle.']);
        $customer = $this->makeCustomerWithAddress();

        return Booking::factory()->create([
            'customer_id' => $customer->id,
            'service_id' => $service->id,
            'cleaner_id' => $cleaner->id,
            'address_id' => $customer->addresses->first()->id,
            'scheduled_date' => today()->toDateString(),
            'start_time' => '10:00',
            'end_time' => '12:00',
            'duration_hours' => 2,
            'status' => BookingStatus::Confirmed,
        ])->load(['customer.user', 'service', 'services', 'cleaner.user']);
    }

    public function test_confirmation_email_renders_with_the_booking_summary(): void
    {
        $booking = $this->bookingWithCleaner();
        $html = $this->render($booking, 'booking_received', $booking->customer->user);

        $this->assertStringContainsString('Thanks for your booking', $html);
        $this->assertStringContainsString($booking->reference, $html);
        $this->assertStringContainsString('Deep Clean', $html);
    }

    public function test_morning_email_shows_the_cleaner_profile(): void
    {
        $booking = $this->bookingWithCleaner();
        $html = $this->render($booking, 'booking_morning', $booking->customer->user);

        $this->assertStringContainsString($booking->cleaner->user->name, $html);
        $this->assertStringContainsString('Ten years of sparkle.', $html);
    }

    public function test_guest_email_links_to_the_token_management_page(): void
    {
        $booking = $this->bookingWithCleaner();
        $booking->forceFill(['guest_token' => str_repeat('a', 48)])->save();

        $html = $this->render($booking->fresh(['customer.user', 'service', 'services', 'cleaner.user']), 'booking_received', $booking->customer->user);

        $this->assertStringContainsString('/guest/bookings/'.str_repeat('a', 48), $html);
    }
}
