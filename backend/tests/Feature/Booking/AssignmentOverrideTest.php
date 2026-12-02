<?php

namespace Tests\Feature\Booking;

use App\Enums\BookingStatus;
use App\Models\Booking;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class AssignmentOverrideTest extends TestCase
{
    use BuildsBookingScenario, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedSettings();
        Notification::fake();
        Carbon::setTestNow('2026-06-10 09:00:00');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function bookingFor($service, $customer, array $overrides = []): Booking
    {
        return Booking::factory()->create(array_merge([
            'customer_id' => $customer->id,
            'service_id' => $service->id,
            'cleaner_id' => null,
            'address_id' => $customer->addresses->first()->id,
            'scheduled_date' => '2026-06-15',
            'start_time' => '10:00',
            'end_time' => '12:00',
            'duration_hours' => 2,
            'price_per_hour' => 50,
            'total_price' => 100,
            'status' => BookingStatus::Pending,
        ], $overrides));
    }

    public function test_an_ineligible_cleaner_can_be_assigned_with_the_override_flag(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $otherService = $this->makeService();
        $customer = $this->makeCustomerWithAddress();
        $cleaner = $this->makeCleaner($otherService); // skilled in a different service
        $booking = $this->bookingFor($service, $customer);

        // Without the override it fails (guarded by the baseline test); with it, it sticks.
        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$booking->id}/assign", [
                'cleaner_id' => $cleaner->id,
                'allow_unavailable' => true,
            ])
            ->assertOk()
            ->assertJsonPath('data.cleaner_id', $cleaner->id);

        $this->assertDatabaseHas('bookings', [
            'id' => $booking->id,
            'cleaner_id' => $cleaner->id,
        ]);
        $this->assertDatabaseHas('booking_cleaner', [
            'booking_id' => $booking->id,
            'cleaner_id' => $cleaner->id,
        ]);
    }
}
