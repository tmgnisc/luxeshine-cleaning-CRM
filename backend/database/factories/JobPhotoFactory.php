<?php

namespace Database\Factories;

use App\Enums\JobPhotoType;
use App\Models\Booking;
use App\Models\Cleaner;
use App\Models\JobPhoto;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<JobPhoto>
 */
class JobPhotoFactory extends Factory
{
    protected $model = JobPhoto::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'booking_id' => Booking::factory(),
            'cleaner_id' => Cleaner::factory(),
            'type' => fake()->randomElement(JobPhotoType::values()),
            'disk' => 'public',
            'path' => 'job-photos/'.fake()->uuid().'.jpg',
            'original_name' => fake()->word().'.jpg',
            'size' => fake()->numberBetween(50_000, 2_000_000),
        ];
    }

    public function before(): static
    {
        return $this->state(['type' => JobPhotoType::Before->value]);
    }

    public function after(): static
    {
        return $this->state(['type' => JobPhotoType::After->value]);
    }
}
