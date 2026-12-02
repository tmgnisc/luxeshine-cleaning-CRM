<?php

namespace Tests\Feature\Cleaner;

use App\Models\CleanerTimeOff;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\BuildsBookingScenario;
use Tests\TestCase;

class TimeOffApprovalTest extends TestCase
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

    public function test_a_requested_time_off_starts_pending_and_does_not_block_the_schedule(): void
    {
        $service = $this->makeService();
        $cleaner = $this->makeCleaner($service);

        $this->actingAs($cleaner->user)
            ->postJson('/api/v1/cleaner/time-off', [
                'start_date' => '2026-06-15',
                'end_date' => '2026-06-15',
                'reason' => 'Appointment',
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', CleanerTimeOff::STATUS_PENDING);

        // Pending time off must NOT remove the cleaner from availability.
        $slots = $this->getJson('/api/v1/public/availability?service_id='.$service->id.'&date=2026-06-15&duration=2')
            ->assertOk()
            ->json('data.slots');
        $this->assertNotEmpty($slots);
    }

    public function test_admin_approval_blocks_the_schedule_for_that_day(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $cleaner = $this->makeCleaner($service);

        $timeOffId = $this->actingAs($cleaner->user)
            ->postJson('/api/v1/cleaner/time-off', [
                'start_date' => '2026-06-15',
                'end_date' => '2026-06-15',
            ])
            ->json('data.id');

        $this->actingAs($admin)
            ->patchJson("/api/v1/admin/time-off/{$timeOffId}/approve")
            ->assertOk();

        $this->assertDatabaseHas('cleaner_time_offs', [
            'id' => $timeOffId,
            'status' => CleanerTimeOff::STATUS_APPROVED,
            'reviewed_by' => $admin->id,
        ]);

        // Now that it is approved, the cleaner is off and no slots remain.
        $this->getJson('/api/v1/public/availability?service_id='.$service->id.'&date=2026-06-15&duration=2')
            ->assertOk()
            ->assertJsonPath('data.slots', []);
    }

    public function test_a_cleaner_cannot_withdraw_approved_time_off(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $cleaner = $this->makeCleaner($service);

        $timeOffId = $this->actingAs($cleaner->user)
            ->postJson('/api/v1/cleaner/time-off', [
                'start_date' => '2026-06-15',
                'end_date' => '2026-06-15',
            ])
            ->json('data.id');

        $this->actingAs($admin)->patchJson("/api/v1/admin/time-off/{$timeOffId}/approve")->assertOk();

        $this->actingAs($cleaner->user)
            ->deleteJson("/api/v1/cleaner/time-off/{$timeOffId}")
            ->assertStatus(422);

        $this->assertDatabaseHas('cleaner_time_offs', ['id' => $timeOffId]);
    }

    public function test_admin_can_cancel_approved_time_off(): void
    {
        $admin = User::factory()->admin()->create();
        $service = $this->makeService();
        $cleaner = $this->makeCleaner($service);

        $timeOffId = $this->actingAs($cleaner->user)
            ->postJson('/api/v1/cleaner/time-off', [
                'start_date' => '2026-06-15',
                'end_date' => '2026-06-15',
            ])
            ->json('data.id');

        $this->actingAs($admin)->patchJson("/api/v1/admin/time-off/{$timeOffId}/approve")->assertOk();
        $this->actingAs($admin)->patchJson("/api/v1/admin/time-off/{$timeOffId}/cancel")->assertOk();

        $this->assertDatabaseHas('cleaner_time_offs', [
            'id' => $timeOffId,
            'status' => CleanerTimeOff::STATUS_CANCELLED,
        ]);

        // Cancelled time off frees the schedule again.
        $this->getJson('/api/v1/public/availability?service_id='.$service->id.'&date=2026-06-15&duration=2')
            ->assertOk();
        $slots = $this->getJson('/api/v1/public/availability?service_id='.$service->id.'&date=2026-06-15&duration=2')
            ->json('data.slots');
        $this->assertNotEmpty($slots);
    }
}
