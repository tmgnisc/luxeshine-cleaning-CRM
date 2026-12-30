<?php

namespace App\Http\Resources;

use App\Models\CalendarEvent;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin CalendarEvent
 */
class CalendarEventResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'feed_id' => $this->calendar_feed_id,
            'feed_name' => $this->whenLoaded('feed', fn () => $this->feed->name),
            'feed_location' => $this->whenLoaded('feed', fn () => $this->feed->location),
            'feed_customer_id' => $this->whenLoaded('feed', fn () => $this->feed->customer_id),
            'feed_fixed_rate' => $this->whenLoaded('feed', fn () => $this->feed->fixed_rate !== null ? (float) $this->feed->fixed_rate : null),
            'feed_photos_required' => $this->whenLoaded('feed', fn () => (bool) $this->feed->photos_required),
            'source' => $this->whenLoaded('feed', fn () => $this->feed->source),
            'uid' => $this->uid,
            'summary' => $this->summary,
            'location' => $this->location,
            'status' => $this->status,
            'notes' => $this->notes,
            'starts_on' => $this->starts_on?->toDateString(),
            'ends_on' => $this->ends_on?->toDateString(),
        ];
    }
}
