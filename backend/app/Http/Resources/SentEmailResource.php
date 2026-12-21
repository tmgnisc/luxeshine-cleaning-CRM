<?php

namespace App\Http\Resources;

use App\Models\SentEmail;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin SentEmail
 */
class SentEmailResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'to' => $this->to ?? [],
            'cc' => $this->cc ?? [],
            'subject' => $this->subject,
            'body' => $this->body,
            'status' => $this->status,
            'error' => $this->error,
            'sender_id' => $this->sender_id,
            'sender_name' => $this->whenLoaded('sender', fn () => $this->sender?->name),
            'sent_at' => $this->sent_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
