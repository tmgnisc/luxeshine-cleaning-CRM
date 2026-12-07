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

class DuplicateBookingTest extends TestCase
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

    public function test_admin_can_duplicate_a_booking_onto_a_new_date_copying_services_and_cleaner(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = $this->makeCustomerWithAddress();
        $deepClean = $this->makeService(['price_per_hour' => 50, 'default_duration_hours' => 2]);
        $carpet = $this->makeService(['price_per_hour' => 30, 'default_duration_hours' => 3]);
        $cleaner = $this->makeCleaner($deepClean);
        $cleaner->services()->syncWithoutDetaching([$carpet->id]);

        $source = $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', [
                'customer_id' => $customer->id,
                'service_ids' => [$deepClean->id, $carpet->id],
                'address_id' => $customer->addresses->first()->id,
                'scheduled_date' => '2026-06-15',
                'start_time' => '10:00',
                'duration_hours' => 5,
                'cleaner_ids' => [$cleaner->id],
            ])
            ->assertCreated()
            ->json('data');

        // Mark the source paid and completed to prove the copy does not inherit either.
        Booking::whereKey($source['id'])->update([
            'is_paid' => true,
            'status' => BookingStatus::Completed,
        ]);

        $copy = $this->actingAs($admin)
            ->postJson("/api/v1/admin/bookings/{$source['id']}/duplicate", [
                'scheduled_date' => '2026-06-22',
                'start_time' => '10:00',
                'copy_cleaners' => true,
            ])
            ->assertCreated()
            ->json('data');

        $this->assertNotSame($source['reference'], $copy['reference']);

        $this->assertDatabaseHas('bookings', [
            'id' => $copy['id'],
            'customer_id' => $customer->id,
            'service_id' => $deepClean->id,
            'scheduled_date' => '2026-06-22 00:00:00',
            'duration_hours' => 5,
            'total_price' => 190,
            'status' => BookingStatus::Pending->value,
            'is_paid' => false,
            'cleaner_id' => $cleaner->id,
        ]);

        // Both service lines and the cleaner assignment are copied across.
        $this->assertDatabaseHas('booking_service', ['booking_id' => $copy['id'], 'service_id' => $deepClean->id]);
        $this->assertDatabaseHas('booking_service', ['booking_id' => $copy['id'], 'service_id' => $carpet->id]);
        $this->assertDatabaseHas('booking_cleaner', ['booking_id' => $copy['id'], 'cleaner_id' => $cleaner->id]);
    }

    public function test_duplicate_can_skip_copying_cleaners_and_defaults_to_the_source_date(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = $this->makeCustomerWithAddress();
        $service = $this->makeService();
        $cleaner = $this->makeCleaner($service);

        $source = $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', [
                'customer_id' => $customer->id,
                'service_ids' => [$service->id],
                'address_id' => $customer->addresses->first()->id,
                'scheduled_date' => '2026-06-15',
                'start_time' => '10:00',
                'duration_hours' => 2,
                'cleaner_ids' => [$cleaner->id],
            ])
            ->assertCreated()
            ->json('data');

        $copy = $this->actingAs($admin)
            ->postJson("/api/v1/admin/bookings/{$source['id']}/duplicate", [
                'copy_cleaners' => false,
            ])
            ->assertCreated()
            ->json('data');

        $this->assertDatabaseHas('bookings', [
            'id' => $copy['id'],
            'scheduled_date' => '2026-06-15 00:00:00',
            'cleaner_id' => null,
        ]);
        $this->assertDatabaseMissing('booking_cleaner', ['booking_id' => $copy['id']]);
    }
}
