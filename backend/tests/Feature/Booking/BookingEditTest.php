<?php

namespace Tests\Feature\Booking;

use App\Enums\BookingStatus;
use App\Enums\UserRole;
use App\Models\Booking;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class BookingEditTest extends TestCase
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

    public function test_admin_can_change_the_services_on_a_booking_and_the_price_is_recomputed(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $customer = $this->makeCustomerWithAddress();
        $serviceA = $this->makeService(['price_per_hour' => 50, 'default_duration_hours' => 2]);
        $serviceB = $this->makeService(['price_per_hour' => 80, 'default_duration_hours' => 3]);

        $booking = Booking::factory()->create([
            'customer_id' => $customer->id,
            'service_id' => $serviceA->id,
            'address_id' => $customer->addresses->first()->id,
            'scheduled_date' => '2026-06-20',
            'start_time' => '10:00',
            'end_time' => '12:00',
            'duration_hours' => 2,
            'price_per_hour' => 50,
            'total_price' => 100,
            'price_overridden' => false,
            'price_type' => Booking::PRICE_HOURLY,
            'status' => BookingStatus::Confirmed,
        ]);
        $booking->services()->attach($serviceA->id, ['duration_hours' => 2, 'price_per_hour' => 50, 'line_total' => 100]);

        // Add the second service and extend to the combined default duration (5h):
        // total = 50*2 + 80*3 = 340 at the default duration.
        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$booking->id}", [
                'service_ids' => [$serviceA->id, $serviceB->id],
                'duration_hours' => 5,
            ])
            ->assertOk()
            ->assertJsonPath('data.total_price', 340);

        $this->assertEqualsCanonicalizing(
            [$serviceA->id, $serviceB->id],
            $booking->services()->pluck('services.id')->all(),
        );
        // Primary service is re-pointed to the first of the selection.
        $this->assertSame($serviceA->id, $booking->fresh()->service_id);
    }

    public function test_a_hand_set_price_survives_a_service_change(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $customer = $this->makeCustomerWithAddress();
        $serviceA = $this->makeService(['price_per_hour' => 50, 'default_duration_hours' => 2]);
        $serviceB = $this->makeService(['price_per_hour' => 80, 'default_duration_hours' => 3]);

        $booking = Booking::factory()->create([
            'customer_id' => $customer->id,
            'service_id' => $serviceA->id,
            'address_id' => $customer->addresses->first()->id,
            'scheduled_date' => '2026-06-20',
            'start_time' => '10:00',
            'end_time' => '12:00',
            'duration_hours' => 2,
            'price_per_hour' => 50,
            'total_price' => 275,
            'price_overridden' => true,
            'price_type' => Booking::PRICE_FIXED,
            'status' => BookingStatus::Confirmed,
        ]);
        $booking->services()->attach($serviceA->id, ['duration_hours' => 2, 'price_per_hour' => 50, 'line_total' => 100]);

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$booking->id}", [
                'service_ids' => [$serviceA->id, $serviceB->id],
            ])
            ->assertOk()
            ->assertJsonPath('data.total_price', 275);
    }
}
