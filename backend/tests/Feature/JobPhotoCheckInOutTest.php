<?php

namespace Tests\Feature;

use App\Enums\BookingStatus;
use App\Models\Booking;
use App\Models\Cleaner;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class JobPhotoCheckInOutTest extends TestCase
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

    private function confirmedJob(Cleaner $cleaner, BookingStatus $status = BookingStatus::Confirmed): Booking
    {
        return Booking::factory()->create([
            'cleaner_id' => $cleaner->id,
            'status' => $status,
        ]);
    }

    private function fakePhoto(string $name = 'photo.jpg'): UploadedFile
    {
        return UploadedFile::fake()->create($name, 120, 'image/jpeg');
    }

    public function test_a_cleaner_can_upload_before_photos_for_their_job(): void
    {
        Storage::fake('public');
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->confirmedJob($cleaner);

        $this->actingAs($user)
            ->postJson("/api/v1/cleaner/jobs/{$job->id}/photos", [
                'type' => 'before',
                'photos' => [$this->fakePhoto()],
            ])
            ->assertOk()
            ->assertJsonPath('data.0.type', 'before');

        $this->assertDatabaseHas('job_photos', [
            'booking_id' => $job->id,
            'cleaner_id' => $cleaner->id,
            'type' => 'before',
        ]);

        $path = $job->photos()->first()->path;
        Storage::disk('public')->assertExists($path);
    }

    public function test_check_in_is_blocked_until_a_before_photo_exists(): void
    {
        Storage::fake('public');
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->confirmedJob($cleaner);

        $this->actingAs($user)
            ->postJson("/api/v1/cleaner/jobs/{$job->id}/start")
            ->assertStatus(422)
            ->assertJsonValidationErrors('photos');

        $this->assertSame(BookingStatus::Confirmed, $job->fresh()->status);
    }

    public function test_check_in_records_the_start_time_once_a_before_photo_exists(): void
    {
        Storage::fake('public');
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->confirmedJob($cleaner);
        $job->photos()->create([
            'cleaner_id' => $cleaner->id, 'type' => 'before', 'disk' => 'public', 'path' => 'job-photos/x.jpg',
        ]);

        $this->actingAs($user)
            ->postJson("/api/v1/cleaner/jobs/{$job->id}/start")
            ->assertOk()
            ->assertJsonPath('data.status', 'in_progress');

        $fresh = $job->fresh();
        $this->assertSame(BookingStatus::InProgress, $fresh->status);
        $this->assertNotNull($fresh->started_at);
    }

    public function test_check_out_is_blocked_until_an_after_photo_exists(): void
    {
        Storage::fake('public');
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->confirmedJob($cleaner, BookingStatus::InProgress);

        $this->actingAs($user)
            ->postJson("/api/v1/cleaner/jobs/{$job->id}/complete")
            ->assertStatus(422)
            ->assertJsonValidationErrors('photos');

        $this->assertSame(BookingStatus::InProgress, $job->fresh()->status);
    }

    public function test_check_out_records_the_completion_time_once_an_after_photo_exists(): void
    {
        Storage::fake('public');
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->confirmedJob($cleaner, BookingStatus::InProgress);
        $job->photos()->create([
            'cleaner_id' => $cleaner->id, 'type' => 'after', 'disk' => 'public', 'path' => 'job-photos/y.jpg',
        ]);

        $this->actingAs($user)
            ->postJson("/api/v1/cleaner/jobs/{$job->id}/complete")
            ->assertOk()
            ->assertJsonPath('data.status', 'completed');

        $fresh = $job->fresh();
        $this->assertSame(BookingStatus::Completed, $fresh->status);
        $this->assertNotNull($fresh->completed_at);
    }

    public function test_a_cleaner_can_delete_a_photo_before_the_job_is_final(): void
    {
        Storage::fake('public');
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->confirmedJob($cleaner);
        $path = UploadedFile::fake()->create('p.jpg', 50, 'image/jpeg')->store("job-photos/{$job->id}", 'public');
        $photo = $job->photos()->create([
            'cleaner_id' => $cleaner->id, 'type' => 'before', 'disk' => 'public', 'path' => $path,
        ]);

        $this->actingAs($user)
            ->deleteJson("/api/v1/cleaner/jobs/{$job->id}/photos/{$photo->id}")
            ->assertOk();

        $this->assertDatabaseMissing('job_photos', ['id' => $photo->id]);
        Storage::disk('public')->assertMissing($path);
    }

    public function test_a_cleaner_cannot_upload_photos_to_another_cleaners_job(): void
    {
        Storage::fake('public');
        [$user] = $this->cleanerUser();
        [, $otherCleaner] = $this->cleanerUser();
        $job = $this->confirmedJob($otherCleaner);

        $this->actingAs($user)
            ->postJson("/api/v1/cleaner/jobs/{$job->id}/photos", [
                'type' => 'before',
                'photos' => [$this->fakePhoto()],
            ])
            ->assertNotFound();
    }

    public function test_upload_rejects_a_non_image_file(): void
    {
        Storage::fake('public');
        [$user, $cleaner] = $this->cleanerUser();
        $job = $this->confirmedJob($cleaner);

        $this->actingAs($user)
            ->postJson("/api/v1/cleaner/jobs/{$job->id}/photos", [
                'type' => 'before',
                'photos' => [UploadedFile::fake()->create('notes.pdf', 100, 'application/pdf')],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('photos.0');
    }
}
