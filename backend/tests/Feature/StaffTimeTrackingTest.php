<?php

namespace Tests\Feature;

use App\Enums\BookingStatus;
use App\Models\Booking;
use App\Models\Cleaner;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StaffTimeTrackingTest extends TestCase
{
    use RefreshDatabase;

    /**
     * @return array{0: User, 1: Cleaner}
     */
    private function cleanerUser(): array
    {
        $user = User::factory()->cleaner()->create();
        $cleaner = Cleaner::factory()->create(['user_id' => $user->id, 'is_available' => true]);

        return [$user, $cleaner];
    }

    private function job(Cleaner $cleaner, BookingStatus $status = BookingStatus::Confirmed, array $overrides = []): Booking
    {
        return Booking::factory()->create(array_merge([
            'cleaner_id' => $cleaner->id,
            'status' => $status,
        ], $overrides));
    }

    public function test_a_cleaner_can_clock_in_and_out_of_a_confirmed_job_without_photos(): void
    {
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->job($cleaner);

        $this->actingAs($user)->postJson("/api/v1/cleaner/jobs/{$job->id}/clock-in")->assertOk();
        $this->assertNotNull($job->fresh()->work_started_at);
        // Status is untouched — the time log is independent of the photo workflow.
        $this->assertSame(BookingStatus::Confirmed, $job->fresh()->status);

        $this->actingAs($user)->postJson("/api/v1/cleaner/jobs/{$job->id}/clock-out")->assertOk();
        $this->assertNotNull($job->fresh()->work_ended_at);
    }

    public function test_a_pending_job_cannot_be_clocked_in(): void
    {
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->job($cleaner, BookingStatus::Pending);

        $this->actingAs($user)
            ->postJson("/api/v1/cleaner/jobs/{$job->id}/clock-in")
            ->assertStatus(422)
            ->assertJsonValidationErrors('work_log');

        $this->assertNull($job->fresh()->work_started_at);
    }

    public function test_clock_out_requires_an_open_clock_in(): void
    {
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->job($cleaner);

        $this->actingAs($user)
            ->postJson("/api/v1/cleaner/jobs/{$job->id}/clock-out")
            ->assertStatus(422)
            ->assertJsonValidationErrors('work_log');
    }

    public function test_a_job_with_photos_optional_can_start_without_a_photo(): void
    {
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->job($cleaner, BookingStatus::Confirmed, ['photos_required' => false]);

        $this->actingAs($user)->postJson("/api/v1/cleaner/jobs/{$job->id}/start")->assertOk();

        $this->assertSame(BookingStatus::InProgress, $job->fresh()->status);
    }

    public function test_employee_attendance_clock_in_then_out_is_one_shift(): void
    {
        [$user, $cleaner] = $this->cleanerUser();

        $this->actingAs($user)->postJson('/api/v1/cleaner/attendance/clock-in')
            ->assertOk()
            ->assertJsonPath('data.status', 'in');

        $this->assertDatabaseHas('cleaner_attendances', [
            'cleaner_id' => $cleaner->id,
        ]);
        $this->assertSame(1, $cleaner->attendances()->whereDate('work_date', today())->count());

        $this->actingAs($user)->postJson('/api/v1/cleaner/attendance/clock-out')
            ->assertOk()
            ->assertJsonPath('data.status', 'done');

        // Once the shift is finished, clocking in again today is refused.
        $this->actingAs($user)->postJson('/api/v1/cleaner/attendance/clock-in')
            ->assertStatus(422)
            ->assertJsonValidationErrors('attendance');
    }
}
