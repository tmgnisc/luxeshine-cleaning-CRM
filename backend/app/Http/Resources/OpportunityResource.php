<?php

namespace App\Http\Resources;

use App\Models\Opportunity;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin Opportunity
 */
class OpportunityResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'reference' => $this->reference,
            'contact_name' => $this->contact_name,
            'contact_email' => $this->contact_email,
            'contact_phone' => $this->contact_phone,
            'title' => $this->title,
            'stage' => $this->stage->value,
            'stage_label' => $this->stage->label(),
            'reports_as' => $this->stage->reportsAs(),
            'value' => (float) $this->value,
            'source' => $this->source->value,
            'source_label' => $this->source->label(),
            'click_id_field' => $this->source->clickIdField(),
            'is_won' => $this->stage->isWon(),
            'is_lost' => $this->stage->isLost(),

            'gclid' => $this->gclid,
            'fbclid' => $this->fbclid,
            'ttclid' => $this->ttclid,
            'utm_source' => $this->utm_source,
            'utm_medium' => $this->utm_medium,
            'utm_campaign' => $this->utm_campaign,
            'utm_term' => $this->utm_term,
            'utm_content' => $this->utm_content,
            'landing_page' => $this->landing_page,
            'referrer' => $this->referrer,

            'notes' => $this->notes,
            'lost_reason' => $this->lost_reason,

            'customer_id' => $this->customer_id,
            'booking_id' => $this->booking_id,
            'service_id' => $this->service_id,
            'assigned_to' => $this->assigned_to,

            'customer' => $this->whenLoaded('customer', fn () => $this->customer ? [
                'id' => $this->customer->id,
                'name' => $this->customer->user?->name,
            ] : null),
            'service' => $this->whenLoaded('service', fn () => $this->service ? [
                'id' => $this->service->id,
                'name' => $this->service->name,
            ] : null),
            'assignee' => $this->whenLoaded('assignee', fn () => $this->assignee ? [
                'id' => $this->assignee->id,
                'name' => $this->assignee->name,
            ] : null),

            'first_response_at' => $this->first_response_at?->toIso8601String(),
            'won_at' => $this->won_at?->toIso8601String(),
            'lost_at' => $this->lost_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
