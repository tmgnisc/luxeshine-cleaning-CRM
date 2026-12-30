<?php

namespace Tests\Feature\Booking;

use App\Enums\BookingStatus;
use App\Models\Booking;
use App\Models\User;
use App\Notifications\BookingNotification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

/**
 * The admin-approval gate: while it is on (the seeded default), customers and
 * cleaners hear nothing the instant a request is made — the customer only gets
 * emailed once an admin confirms the booking, and an assigned cleaner is told
 * about the job only then too. Admin alerts are never held.
 */
class ApprovalGatingTest extends TestCase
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

    public function test_a_new_booking_holds_the_customer_email_but_alerts_admins(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $customer = $this->makeCustomerWithAddress();

        $this->actingAs($customer->user)
            ->postJson('/api/v1/customer/bookings', [
                'service_id' => $service->id,
                'address_id' => $customer->addresses->first()->id,
                'scheduled_date' => '2026-06-15',
                'start_time' => '10:00',
                'duration_hours' => 2,
            ])
            ->assertCreated();

        // The customer is NOT acknowledged until an admin signs it off.
        Notification::assertNotSentTo(
            $customer->user,
            BookingNotification::class,
            fn (BookingNotification $n) => $n->event === 'booking_received',
        );

        // The admin is told there is a booking awaiting approval.
        Notification::assertSentTo(
            $admin,
            BookingNotification::class,
            fn (BookingNotification $n) => $n->event === 'admin_new_booking',
        );
    }

    public function test_confirming_releases_the_customer_and_staff_emails(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $customer = $this->makeCustomerWithAddress();
        $cleaner = $this->makeCleaner($service);

        $bookingId = $this->actingAs($customer->user)
            ->postJson('/api/v1/customer/bookings', [
                'service_id' => $service->id,
                'address_id' => $customer->addresses->first()->id,
                'scheduled_date' => '2026-06-15',
                'start_time' => '10:00',
                'duration_hours' => 2,
            ])
            ->assertCreated()->json('data.id');

        // Assigning while still pending must not reach the cleaner yet.
        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$bookingId}/assign", ['cleaner_id' => $cleaner->id])
            ->assertOk();

        Notification::assertNotSentTo(
            $cleaner->user,
            BookingNotification::class,
            fn (BookingNotification $n) => $n->event === 'job_assigned',
        );

        // Confirming the booking is the approval — now both emails go out.
        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$bookingId}/status", ['status' => 'confirmed'])
            ->assertOk();

        Notification::assertSentTo(
            $customer->user,
            BookingNotification::class,
            fn (BookingNotification $n) => $n->event === 'booking_confirmed',
        );
        Notification::assertSentTo(
            $cleaner->user,
            BookingNotification::class,
            fn (BookingNotification $n) => $n->event === 'job_assigned',
        );
    }

    public function test_a_customer_reschedule_request_is_held_from_the_customer_but_alerts_admins(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $customer = $this->makeCustomerWithAddress();
        $cleaner = $this->makeCleaner($service);

        $booking = Booking::factory()->create([
            'customer_id' => $customer->id,
            'service_id' => $service->id,
            'cleaner_id' => $cleaner->id,
            'address_id' => $customer->addresses->first()->id,
            'scheduled_date' => '2026-06-20',
            'start_time' => '10:00',
            'end_time' => '12:00',
            'duration_hours' => 2,
            'price_per_hour' => 50,
            'total_price' => 100,
            'status' => BookingStatus::Confirmed,
        ]);

        $this->actingAs($customer->user)
            ->putJson("/api/v1/customer/bookings/{$booking->id}/reschedule", [
                'scheduled_date' => '2026-06-21',
                'start_time' => '11:00',
            ])
            ->assertOk();

        Notification::assertNotSentTo(
            $customer->user,
            BookingNotification::class,
            fn (BookingNotification $n) => $n->event === 'reschedule_requested',
        );
        Notification::assertSentTo(
            $admin,
            BookingNotification::class,
            fn (BookingNotification $n) => $n->event === 'admin_reschedule_requested',
        );
    }

    public function test_turning_the_gate_off_restores_the_immediate_acknowledgement(): void
    {
        $this->setApprovalRequired(false);

        $service = $this->makeService();
        $customer = $this->makeCustomerWithAddress();

        $this->actingAs($customer->user)
            ->postJson('/api/v1/customer/bookings', [
                'service_id' => $service->id,
                'address_id' => $customer->addresses->first()->id,
                'scheduled_date' => '2026-06-15',
                'start_time' => '10:00',
                'duration_hours' => 2,
            ])
            ->assertCreated();

        Notification::assertSentTo(
            $customer->user,
            BookingNotification::class,
            fn (BookingNotification $n) => $n->event === 'booking_received',
        );
    }
}
