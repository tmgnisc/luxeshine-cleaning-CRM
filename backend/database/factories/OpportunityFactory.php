<?php

namespace Database\Factories;

use App\Enums\OpportunitySource;
use App\Enums\OpportunityStage;
use App\Models\Opportunity;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<Opportunity>
 */
class OpportunityFactory extends Factory
{
    protected $model = Opportunity::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'reference' => 'OPP-'.strtoupper(Str::random(6)),
            'contact_name' => fake()->name(),
            'contact_email' => fake()->safeEmail(),
            'contact_phone' => fake()->numerify('02########'),
            'title' => fake()->randomElement(['Regular clean', 'Deep clean', 'End of lease', 'Office clean']),
            'stage' => OpportunityStage::NewEnquiry->value,
            'value' => fake()->randomElement([0, 180, 240, 285, 340, 480]),
            'source' => fake()->randomElement(OpportunitySource::values()),
            'notes' => fake()->optional()->sentence(),
        ];
    }

    public function stage(OpportunityStage $stage): static
    {
        return $this->state(['stage' => $stage->value]);
    }

    public function source(OpportunitySource $source): static
    {
        return $this->state(fn () => [
            'source' => $source->value,
            'gclid' => $source === OpportunitySource::GoogleAds ? Str::random(20) : null,
            'fbclid' => $source === OpportunitySource::Meta ? Str::random(20) : null,
            'ttclid' => $source === OpportunitySource::TikTok ? Str::random(20) : null,
        ]);
    }

    public function won(): static
    {
        return $this->state([
            'stage' => OpportunityStage::Won->value,
            'won_at' => now(),
            'first_response_at' => now()->subHours(2),
        ]);
    }

    public function lost(): static
    {
        return $this->state([
            'stage' => OpportunityStage::Lost->value,
            'lost_at' => now(),
        ]);
    }
}
