<?php

namespace Tests\Feature\Public;

use App\Models\Booking;
use App\Models\User;
use App\Notifications\BookingNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class GuestBookingTest extends TestCase
{
    use BuildsBookingScenario, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedSettings();
        Notification::fake();
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(int $serviceId, array $overrides = []): array
    {
        return array_merge([
            'name' => 'Guest Person',
            'email' => 'guest@example.test',
            'phone' => '+64 21 555 0000',
            'service_id' => $serviceId,
            'scheduled_date' => today()->addDays(4)->toDateString(),
            'start_time' => '10:00',
            'duration_hours' => 2,
            'customer_notes' => 'Front door code 1234',
            'address' => [
                'line1' => '10 Queen Street',
                'suburb' => 'CBD',
                'city' => 'Auckland',
            ],
        ], $overrides);
    }

    public function test_a_guest_can_book_without_an_account(): void
    {
        // This covers the immediate acknowledgement email, so disable the
        // admin-approval hold that would otherwise defer it until confirmation.
        $this->setApprovalRequired(false);

        $service = $this->makeService();

        $response = $this->postJson('/api/v1/public/bookings', $this->payload($service->id));

        $response->assertCreated()->assertJsonPath('data.status', 'pending');

        // A passwordless customer account was created silently.
        $this->assertDatabaseHas('users', ['email' => 'guest@example.test', 'role' => 'customer']);

        $booking = Booking::first();
        $this->assertNotNull($booking->guest_token);
        $this->assertSame($service->id, $booking->service_id);

        // The guest got a confirmation email.
        $user = User::where('email', 'guest@example.test')->first();
        Notification::assertSentTo($user, BookingNotification::class, fn ($n) => $n->event === 'booking_received');
    }

    public function test_a_guest_can_view_reschedule_and_cancel_via_their_token(): void
    {
        $service = $this->makeService();
        $this->postJson('/api/v1/public/bookings', $this->payload($service->id))->assertCreated();
        $token = Booking::first()->guest_token;

        // View
        $this->getJson("/api/v1/public/guest-bookings/{$token}")
            ->assertOk()
            ->assertJsonPath('data.reference', Booking::first()->reference);

        // Reschedule (request for approval)
        $this->putJson("/api/v1/public/guest-bookings/{$token}/reschedule", [
            'scheduled_date' => today()->addDays(6)->toDateString(),
            'start_time' => '12:00',
        ])->assertOk();

        $this->assertSame('pending', Booking::first()->reschedule_status);

        // Cancel
        $this->postJson("/api/v1/public/guest-bookings/{$token}/cancel", ['reason' => 'Plans changed'])
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');
    }

    public function test_an_unknown_token_is_not_found(): void
    {
        $this->getJson('/api/v1/public/guest-bookings/'.str_repeat('x', 48))->assertNotFound();
    }

    public function test_booking_as_a_guest_reuses_an_existing_account(): void
    {
        $service = $this->makeService();
        $existing = User::factory()->customer()->create(['email' => 'repeat@example.test']);

        $this->postJson('/api/v1/public/bookings', $this->payload($service->id, ['email' => 'repeat@example.test']))
            ->assertCreated();

        // No duplicate account for the same email.
        $this->assertSame(1, User::where('email', 'repeat@example.test')->count());
        $this->assertSame($existing->id, Booking::first()->customer->user_id);
    }
}
