<?php

namespace Tests\Feature\Booking;

use App\Models\Address;
use App\Models\Booking;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class UpdateBookingAddressTest extends TestCase
{
    use BuildsBookingScenario, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedSettings();
        Notification::fake();
    }

    public function test_changing_a_bookings_address_refreshes_the_stored_snapshot(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = $this->makeCustomerWithAddress();
        $service = $this->makeService();

        $original = $customer->addresses->first();
        $booking = Booking::factory()->create([
            'customer_id' => $customer->id,
            'service_id' => $service->id,
            'address_id' => $original->id,
            'address_snapshot' => $original->toSnapshot(),
        ]);

        $newAddress = Address::factory()->create([
            'customer_id' => $customer->id,
            'line1' => '42 Totally Different Street',
            'city' => 'Wellington',
        ]);

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$booking->id}", [
                'address_id' => $newAddress->id,
            ])
            ->assertOk();

        $booking->refresh();

        $this->assertSame($newAddress->id, $booking->address_id);
        $this->assertSame('42 Totally Different Street', $booking->address_snapshot['line1']);
        $this->assertSame('Wellington', $booking->address_snapshot['city']);
    }
}
