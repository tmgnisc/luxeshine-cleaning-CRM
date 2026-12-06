<?php

namespace Tests\Feature\Admin;

use App\Models\CleanerTimeOff;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class AdminTimeOffTest extends TestCase
{
    use BuildsBookingScenario, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedSettings();
        Notification::fake();
    }

    public function test_an_admin_can_add_time_off_for_a_cleaner(): void
    {
        $admin = User::factory()->admin()->create();
        $cleaner = $this->makeCleaner($this->makeService());

        $this->actingAs($admin)
            ->postJson("/api/v1/admin/cleaners/{$cleaner->id}/time-off", [
                'start_date' => today()->addDays(5)->toDateString(),
                'end_date' => today()->addDays(7)->toDateString(),
                'reason' => 'Annual leave',
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'approved');

        $this->assertDatabaseHas('cleaner_time_offs', [
            'cleaner_id' => $cleaner->id,
            'status' => CleanerTimeOff::STATUS_APPROVED,
            'reason' => 'Annual leave',
        ]);
    }

    public function test_office_added_time_off_blocks_the_schedule_immediately(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $cleaner = $this->makeCleaner($service);
        $customer = $this->makeCustomerWithAddress();

        $date = today()->addDays(5)->toDateString();

        $this->actingAs($admin)->postJson("/api/v1/admin/cleaners/{$cleaner->id}/time-off", [
            'start_date' => $date,
            'end_date' => $date,
        ])->assertCreated();

        // The cleaner should no longer be eligible for a job on that day.
        $response = $this->actingAs($admin)->getJson('/api/v1/admin/available-cleaners?'.http_build_query([
            'service_id' => $service->id,
            'date' => $date,
            'start_time' => '10:00',
            'duration' => 2,
        ]));

        $response->assertOk();
        $this->assertNotContains($cleaner->id, collect($response->json('data'))->pluck('id')->all());
    }

    public function test_an_admin_can_remove_time_off(): void
    {
        $admin = User::factory()->admin()->create();
        $cleaner = $this->makeCleaner($this->makeService());
        $timeOff = $cleaner->timeOff()->create([
            'start_date' => today()->addDays(3)->toDateString(),
            'end_date' => today()->addDays(3)->toDateString(),
            'status' => CleanerTimeOff::STATUS_APPROVED,
        ]);

        $this->actingAs($admin)
            ->deleteJson("/api/v1/admin/time-off/{$timeOff->id}")
            ->assertOk();

        $this->assertDatabaseMissing('cleaner_time_offs', ['id' => $timeOff->id]);
    }
}
