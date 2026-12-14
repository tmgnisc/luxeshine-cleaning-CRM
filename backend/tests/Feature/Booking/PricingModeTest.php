<?php

namespace Tests\Feature\Booking;

use App\Models\Booking;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class PricingModeTest extends TestCase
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

    /**
     * @return array<string, mixed>
     */
    private function basePayload(int $serviceId, int $customerId, int $addressId): array
    {
        return [
            'customer_id' => $customerId,
            'service_id' => $serviceId,
            'address_id' => $addressId,
            'scheduled_date' => '2026-06-15',
            'start_time' => '10:00',
            'duration_hours' => 2, // 2h × $50 = $100 computed
        ];
    }

    public function test_admin_can_override_the_price_with_a_fixed_quote(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $customer = $this->makeCustomerWithAddress();
        $address = $customer->addresses->first();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', array_merge(
                $this->basePayload($service->id, $customer->id, $address->id),
                ['price_type' => Booking::PRICE_FIXED, 'total_price' => 250],
            ))
            ->assertCreated()
            ->assertJsonPath('data.price_type', Booking::PRICE_FIXED)
            ->assertJsonPath('data.total_price', 250);

        $this->assertDatabaseHas('bookings', [
            'customer_id' => $customer->id,
            'price_type' => Booking::PRICE_FIXED,
            'total_price' => 250,
            'price_overridden' => true,
        ]);
    }

    public function test_an_admin_edited_price_is_hidden_from_the_customer_but_visible_to_the_admin(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $customer = $this->makeCustomerWithAddress();
        $address = $customer->addresses->first();

        $bookingId = $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', array_merge(
                $this->basePayload($service->id, $customer->id, $address->id),
                ['price_type' => Booking::PRICE_FIXED, 'total_price' => 250],
            ))
            ->assertCreated()
            ->json('data.id');

        // The admin still sees the real figure.
        $this->actingAs($admin)
            ->getJson("/api/v1/admin/bookings/{$bookingId}")
            ->assertOk()
            ->assertJsonPath('data.total_price', 250)
            ->assertJsonPath('data.price_overridden', true);

        // The customer must not see the hand-set amount at all.
        $this->actingAs($customer->user)
            ->getJson("/api/v1/customer/bookings/{$bookingId}")
            ->assertOk()
            ->assertJsonPath('data.total_price', null)
            ->assertJsonPath('data.price_per_hour', null)
            ->assertJsonPath('data.price_overridden', false)
            ->assertJsonPath('data.price_type', Booking::PRICE_TBD);
    }

    public function test_a_tbd_booking_is_created_with_a_zero_price_until_completion(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $customer = $this->makeCustomerWithAddress();
        $address = $customer->addresses->first();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', array_merge(
                $this->basePayload($service->id, $customer->id, $address->id),
                ['price_type' => Booking::PRICE_TBD],
            ))
            ->assertCreated()
            ->assertJsonPath('data.price_type', Booking::PRICE_TBD)
            ->assertJsonPath('data.total_price', 0);

        $this->assertDatabaseHas('bookings', [
            'customer_id' => $customer->id,
            'price_type' => Booking::PRICE_TBD,
            'total_price' => 0,
        ]);
    }

    public function test_completing_a_tbd_booking_sets_the_final_price(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $customer = $this->makeCustomerWithAddress();
        $address = $customer->addresses->first();
        $cleaner = $this->makeCleaner($service);

        $bookingId = $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', array_merge(
                $this->basePayload($service->id, $customer->id, $address->id),
                ['price_type' => Booking::PRICE_TBD, 'cleaner_id' => $cleaner->id],
            ))
            ->assertCreated()
            ->assertJsonPath('data.total_price', 0)
            ->json('data.id');

        // Walk the lifecycle: confirmed → in progress → completed with a final price.
        foreach (['confirmed', 'in_progress'] as $status) {
            $this->actingAs($admin)
                ->patchJson("/api/v1/admin/bookings/{$bookingId}/status", ['status' => $status])
                ->assertOk();
        }

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$bookingId}/status", [
                'status' => 'completed',
                'total_price' => 180,
            ])
            ->assertOk()
            ->assertJsonPath('data.total_price', 180);

        $this->assertDatabaseHas('bookings', [
            'id' => $bookingId,
            'status' => 'completed',
            'total_price' => 180,
            'price_overridden' => true,
        ]);
    }

    public function test_a_customer_cannot_override_the_computed_price(): void
    {
        $service = $this->makeService();
        $customer = $this->makeCustomerWithAddress();
        $address = $customer->addresses->first();

        // Customer attempts to pass a fixed price — it must be ignored.
        $this->actingAs($customer->user)
            ->postJson('/api/v1/customer/bookings', [
                'service_id' => $service->id,
                'address_id' => $address->id,
                'scheduled_date' => '2026-06-15',
                'start_time' => '10:00',
                'duration_hours' => 2,
                'price_type' => Booking::PRICE_FIXED,
                'total_price' => 5,
            ])
            ->assertCreated()
            ->assertJsonPath('data.total_price', 100);

        $this->assertDatabaseHas('bookings', [
            'customer_id' => $customer->id,
            'total_price' => 100,
            'price_overridden' => false,
        ]);
    }
}
