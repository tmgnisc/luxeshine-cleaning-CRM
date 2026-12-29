<?php

namespace Tests\Feature\Booking;

use App\Enums\BookingStatus;
use App\Enums\JobPhotoType;
use App\Enums\UserRole;
use App\Models\Booking;
use App\Models\Cleaner;
use App\Models\JobPhoto;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class ShowBookingTest extends TestCase
{
    use BuildsBookingScenario, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedSettings();
    }

    public function test_admin_can_load_a_booking_detail(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $customer = $this->makeCustomerWithAddress();

        $booking = Booking::factory()->create([
            'customer_id' => $customer->id,
            'address_id' => $customer->addresses->first()->id,
            'status' => BookingStatus::Pending,
        ]);

        $this->actingAs($admin)
            ->getJson("/api/v1/admin/bookings/{$booking->id}")
            ->assertOk()
            ->assertJsonPath('data.id', $booking->id)
            ->assertJsonPath('data.reference', $booking->reference);
    }

    public function test_admin_can_load_a_booking_detail_with_photos_and_history(): void
    {
        $admin = User::factory()->create(['role' => UserRole::Admin]);
        $customer = $this->makeCustomerWithAddress();
        $cleaner = Cleaner::factory()->create();

        $booking = Booking::factory()->create([
            'customer_id' => $customer->id,
            'address_id' => $customer->addresses->first()->id,
            'cleaner_id' => $cleaner->id,
            'status' => BookingStatus::Completed,
        ]);

        JobPhoto::create([
            'booking_id' => $booking->id,
            'cleaner_id' => $cleaner->id,
            'type' => JobPhotoType::Before,
            'path' => 'job-photos/example.jpg',
            'original_name' => 'example.jpg',
            'size' => 1024,
        ]);

        $this->actingAs($admin)
            ->getJson("/api/v1/admin/bookings/{$booking->id}")
            ->assertOk()
            ->assertJsonPath('data.id', $booking->id)
            ->assertJsonCount(1, 'data.photos');
    }
}
