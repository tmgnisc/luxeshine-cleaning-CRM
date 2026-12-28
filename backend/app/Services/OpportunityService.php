<?php

namespace App\Services;

use App\Enums\OpportunitySource;
use App\Enums\OpportunityStage;
use App\Models\Opportunity;
use Illuminate\Support\Str;

class OpportunityService
{
    /**
     * Create an opportunity, inferring the paid source from attribution when it
     * is not given, and stamping first-response time if it already starts past
     * the "new enquiry" stage.
     *
     * @param  array<string, mixed>  $data
     */
    public function create(array $data): Opportunity
    {
        $data['reference'] ??= $this->generateReference();

        if (empty($data['source'])) {
            $data['source'] = OpportunitySource::fromAttribution(
                $data['gclid'] ?? null,
                $data['fbclid'] ?? null,
                $data['ttclid'] ?? null,
                $data['utm_source'] ?? null,
            )->value;
        }

        $stageValue = $data['stage'] ?? OpportunityStage::NewEnquiry->value;
        $stage = $stageValue instanceof OpportunityStage
            ? $stageValue
            : OpportunityStage::from($stageValue);
        $data['stage'] = $stage->value;

        if ($stage !== OpportunityStage::NewEnquiry && empty($data['first_response_at'])) {
            $data['first_response_at'] = now();
        }
        if ($stage->isWon() && empty($data['won_at'])) {
            $data['won_at'] = now();
        }
        if ($stage->isLost() && empty($data['lost_at'])) {
            $data['lost_at'] = now();
        }

        return Opportunity::create($data);
    }

    /**
     * Move an opportunity to a new stage, keeping the lifecycle timestamps in
     * step: first reply is stamped the first time it leaves "new enquiry", and
     * won/lost times are set or cleared as the stage enters or leaves them.
     */
    public function moveToStage(Opportunity $opportunity, OpportunityStage $stage, ?string $lostReason = null): Opportunity
    {
        $attributes = ['stage' => $stage];

        if ($stage !== OpportunityStage::NewEnquiry && $opportunity->first_response_at === null) {
            $attributes['first_response_at'] = now();
        }

        $attributes['won_at'] = $stage->isWon() ? ($opportunity->won_at ?? now()) : null;

        if ($stage->isLost()) {
            $attributes['lost_at'] = $opportunity->lost_at ?? now();
            $attributes['lost_reason'] = $lostReason ?? $opportunity->lost_reason;
        } else {
            $attributes['lost_at'] = null;
            $attributes['lost_reason'] = null;
        }

        $opportunity->update($attributes);

        return $opportunity;
    }

    private function generateReference(): string
    {
        do {
            $reference = 'OPP-'.strtoupper(Str::random(6));
        } while (Opportunity::where('reference', $reference)->exists());

        return $reference;
    }
}
