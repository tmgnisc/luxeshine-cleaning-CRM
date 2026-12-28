<?php

namespace App\Http\Resources;

use App\Models\JobPhoto;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin JobPhoto
 */
class JobPhotoResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'booking_id' => $this->booking_id,
            'type' => $this->type->value,
            'url' => $this->url(),
            'original_name' => $this->original_name,
            'size' => $this->size,
            'uploaded_by' => $this->whenLoaded('cleaner', fn () => $this->cleaner?->user?->name),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
