<?php

namespace Tests\Feature\Booking;

use App\Models\User;
use App\Notifications\BookingNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class MultiServiceCleanerTest extends TestCase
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

    public function test_admin_can_create_a_booking_with_multiple_services(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = $this->makeCustomerWithAddress();
        $deepClean = $this->makeService(['price_per_hour' => 50, 'default_duration_hours' => 2]);
        $carpet = $this->makeService(['price_per_hour' => 30, 'default_duration_hours' => 3]);

        $response = $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', [
                'customer_id' => $customer->id,
                'service_ids' => [$deepClean->id, $carpet->id],
                'address_id' => $customer->addresses->first()->id,
                'scheduled_date' => '2026-06-15',
                'start_time' => '10:00',
                'duration_hours' => 5, // 2 + 3
            ])
            ->assertCreated();

        $bookingId = $response->json('data.id');

        // Both services attached; total = 50*2 + 30*3 = 190.
        $this->assertDatabaseCount('booking_service', 2);
        $this->assertDatabaseHas('bookings', [
            'id' => $bookingId,
            'service_id' => $deepClean->id, // primary = first selected
            'duration_hours' => 5,
            'total_price' => 190,
        ]);
    }

    public function test_admin_can_assign_multiple_cleaners_and_both_are_notified(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = $this->makeCustomerWithAddress();
        $service = $this->makeService();

        $first = $this->makeCleaner($service);
        $second = $this->makeCleaner($service);

        $booking = $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', [
                'customer_id' => $customer->id,
                'service_ids' => [$service->id],
                'address_id' => $customer->addresses->first()->id,
                'scheduled_date' => '2026-06-15',
                'start_time' => '10:00',
                'duration_hours' => 2,
            ])
            ->assertCreated()->json('data.id');

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$booking}/assign", ['cleaner_ids' => [$first->id, $second->id]])
            ->assertOk()
            ->assertJsonPath('data.cleaner_id', $first->id);

        $this->assertDatabaseHas('booking_cleaner', ['booking_id' => $booking, 'cleaner_id' => $first->id]);
        $this->assertDatabaseHas('booking_cleaner', ['booking_id' => $booking, 'cleaner_id' => $second->id]);

        // Assigning a still-pending booking must not email staff yet.
        Notification::assertNotSentTo($first->user, BookingNotification::class, fn ($n) => $n->event === 'job_assigned');

        // Confirming the booking releases the assignment email to both cleaners.
        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$booking}/status", ['status' => 'confirmed'])
            ->assertOk();

        Notification::assertSentTo($first->user, BookingNotification::class, fn ($n) => $n->event === 'job_assigned');
        Notification::assertSentTo($second->user, BookingNotification::class, fn ($n) => $n->event === 'job_assigned');
    }

    public function test_a_cleaner_missing_one_of_the_services_cannot_be_assigned(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = $this->makeCustomerWithAddress();
        $service = $this->makeService();
        $otherService = $this->makeService();

        // Cleaner is skilled in `service` only, not `otherService`.
        $cleaner = $this->makeCleaner($service);

        $booking = $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', [
                'customer_id' => $customer->id,
                'service_ids' => [$service->id, $otherService->id],
                'address_id' => $customer->addresses->first()->id,
                'scheduled_date' => '2026-06-15',
                'start_time' => '10:00',
                'duration_hours' => 4,
            ])
            ->assertCreated()->json('data.id');

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$booking}/assign", ['cleaner_ids' => [$cleaner->id]])
            ->assertStatus(422)
            ->assertJsonValidationErrors('cleaner_ids');
    }

    public function test_customer_can_book_multiple_services(): void
    {
        $customer = $this->makeCustomerWithAddress();
        $s1 = $this->makeService(['price_per_hour' => 40, 'default_duration_hours' => 2]);
        $s2 = $this->makeService(['price_per_hour' => 60, 'default_duration_hours' => 1]);

        $response = $this->actingAs($customer->user)
            ->postJson('/api/v1/customer/bookings', [
                'service_ids' => [$s1->id, $s2->id],
                'address_id' => $customer->addresses->first()->id,
                'scheduled_date' => '2026-06-20',
                'start_time' => '10:00',
                'duration_hours' => 3, // 2 + 1
            ])
            ->assertCreated();

        $this->assertDatabaseCount('booking_service', 2);
        // total = 40*2 + 60*1 = 140.
        $this->assertDatabaseHas('bookings', [
            'id' => $response->json('data.id'),
            'total_price' => 140,
        ]);
    }
}
