<?php

namespace Tests\Feature\Booking;

use App\Models\Booking;
use App\Models\CalendarEvent;
use App\Models\CalendarFeed;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class QuoteBookingTest extends TestCase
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
    private function payload(array $overrides = []): array
    {
        $customer = $this->makeCustomerWithAddress();
        $service = $this->makeService(['price_per_hour' => 50, 'default_duration_hours' => 3, 'min_duration_hours' => 2]);

        return array_merge([
            'customer_id' => $customer->id,
            'service_ids' => [$service->id],
            'address_id' => $customer->addresses->first()->id,
            'scheduled_date' => '2026-06-15',
            'start_time' => '10:00',
            'duration_hours' => 3,
        ], $overrides);
    }

    public function test_a_quote_visit_is_free_and_ignores_the_service_minimum_length(): void
    {
        $admin = User::factory()->admin()->create();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', $this->payload(['booking_type' => 'quote', 'duration_hours' => 0.5]))
            ->assertCreated()
            ->assertJsonPath('data.booking_type', 'quote')
            ->assertJsonPath('data.total_price', 0);
    }

    public function test_bookings_default_to_work_and_can_be_filtered_by_type(): void
    {
        $admin = User::factory()->admin()->create();
        $this->actingAs($admin)->postJson('/api/v1/admin/bookings', $this->payload())->assertCreated()
            ->assertJsonPath('data.booking_type', 'work')
            ->assertJsonPath('data.total_price', 150);
        $this->actingAs($admin)->postJson('/api/v1/admin/bookings', $this->payload(['booking_type' => 'quote']))->assertCreated();

        $this->actingAs($admin)->getJson('/api/v1/admin/bookings?booking_type=quote')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.booking_type', 'quote');
    }

    public function test_converting_a_quote_into_work_prices_it_from_its_services(): void
    {
        $admin = User::factory()->admin()->create();
        $id = $this->actingAs($admin)
            ->postJson('/api/v1/admin/bookings', $this->payload(['booking_type' => 'quote']))
            ->json('data.id');

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/bookings/{$id}", ['booking_type' => 'work'])
            ->assertOk()
            ->assertJsonPath('data.booking_type', 'work')
            ->assertJsonPath('data.total_price', 150);

        $this->assertFalse(Booking::find($id)->price_overridden);
    }

    public function test_admin_notes_on_a_stay_survive_a_feed_resync(): void
    {
        $admin = User::factory()->admin()->create();
        $feed = CalendarFeed::create(['name' => 'Lake House', 'source' => 'airbnb', 'url' => 'https://example.test/f.ics', 'is_active' => true]);
        $event = CalendarEvent::create([
            'calendar_feed_id' => $feed->id, 'uid' => 'stay-1@airbnb.com', 'summary' => 'Reserved',
            'starts_on' => '2026-06-12', 'ends_on' => '2026-06-15', 'status' => 'reserved',
        ]);

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/calendar-events/{$event->id}/notes", ['notes' => 'Bring extra linen'])
            ->assertOk()
            ->assertJsonPath('data.notes', 'Bring extra linen');

        Http::fake(['*' => Http::response(implode("\r\n", [
            'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:stay-1@airbnb.com', 'SUMMARY:Reserved',
            'DTSTART;VALUE=DATE:20260612', 'DTEND;VALUE=DATE:20260616', 'END:VEVENT', 'END:VCALENDAR',
        ]))]);
        $this->actingAs($admin)->postJson("/api/v1/admin/calendar-feeds/{$feed->id}/sync")->assertOk();

        $event->refresh();
        $this->assertSame('Bring extra linen', $event->notes);
        $this->assertSame('2026-06-16', $event->ends_on->toDateString());

        $this->actingAs($admin)->getJson('/api/v1/admin/schedule/calendars?from=2026-06-01&to=2026-06-30')
            ->assertOk()
            ->assertJsonPath('data.0.events.0.notes', 'Bring extra linen');
    }
}
