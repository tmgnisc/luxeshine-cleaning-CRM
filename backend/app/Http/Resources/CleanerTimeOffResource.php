<?php

namespace App\Http\Resources;

use App\Models\CleanerTimeOff;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin CleanerTimeOff
 */
class CleanerTimeOffResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'start_date' => $this->start_date?->toDateString(),
            'end_date' => $this->end_date?->toDateString(),
            'reason' => $this->reason,
            'status' => $this->status ?? 'approved',
            'reviewed_at' => $this->reviewed_at?->toIso8601String(),
            'cleaner_id' => $this->cleaner_id,
            'cleaner' => $this->whenLoaded('cleaner', fn () => [
                'id' => $this->cleaner?->id,
                'name' => $this->cleaner?->user?->name,
            ]),
        ];
    }
}
