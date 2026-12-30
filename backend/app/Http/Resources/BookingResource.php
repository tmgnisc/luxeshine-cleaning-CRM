<?php

namespace App\Http\Resources;

use App\Models\Booking;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin Booking
 */
class BookingResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $viewer = $request->user();
        // A price an admin set by hand (price_overridden) is internal: customers
        // and guests must not see the amount. Staff — admins and the assigned
        // cleaner — still see it. Guests have no authenticated user.
        $hidePrice = $this->price_overridden
            && ! ($viewer?->isAdministrative() ?? false)
            && ! ($viewer?->isCleaner() ?? false);

        return [
            'id' => $this->id,
            'reference' => $this->reference,
            'guest_token' => $this->guest_token,
            'booking_type' => $this->booking_type ?? 'work',
            'status' => $this->status->value,
            'source' => $this->source->value,
            'scheduled_date' => $this->scheduled_date?->toDateString(),
            'start_time' => substr((string) $this->start_time, 0, 5),
            'end_time' => substr((string) $this->end_time, 0, 5),
            'duration_hours' => (float) $this->duration_hours,
            'price_per_hour' => $hidePrice ? null : (float) $this->price_per_hour,
            'total_price' => $hidePrice ? null : (float) $this->total_price,
            'price_overridden' => $hidePrice ? false : $this->price_overridden,
            'price_type' => $hidePrice ? Booking::PRICE_TBD : ($this->price_type ?? 'hourly'),
            'is_paid' => $this->is_paid,
            'paid_at' => $this->paid_at?->toIso8601String(),
            'customer_notes' => $this->customer_notes,
            // Job notes written by the office, surfaced to the customer and the
            // assigned cleaner as well as admins (all only ever see their own bookings).
            'job_notes' => $this->internal_notes,
            'internal_notes' => $this->when(
                $request->user()?->isAdministrative() ?? false,
                fn () => $this->internal_notes,
            ),
            'reschedule_status' => $this->reschedule_status ?? 'none',
            'reschedule_date' => $this->reschedule_date?->toDateString(),
            'reschedule_start_time' => $this->reschedule_start_time ? substr((string) $this->reschedule_start_time, 0, 5) : null,
            'reschedule_duration_hours' => $this->reschedule_duration_hours !== null ? (float) $this->reschedule_duration_hours : null,
            'reschedule_reason' => $this->reschedule_reason,
            'reschedule_requested_at' => $this->reschedule_requested_at?->toIso8601String(),
            'cancellation_reason' => $this->cancellation_reason,
            'cancelled_at' => $this->cancelled_at?->toIso8601String(),
            'started_at' => $this->started_at?->toIso8601String(),
            'completed_at' => $this->completed_at?->toIso8601String(),
            'work_started_at' => $this->work_started_at?->toIso8601String(),
            'work_ended_at' => $this->work_ended_at?->toIso8601String(),
            'photos_required' => (bool) $this->photos_required,
            'address_snapshot' => $this->address_snapshot,

            'customer_id' => $this->customer_id,
            'service_id' => $this->service_id,
            'cleaner_id' => $this->cleaner_id,
            'address_id' => $this->address_id,

            'customer' => $this->whenLoaded('customer', fn () => [
                'id' => $this->customer?->id,
                'name' => $this->customer?->user?->name,
                'phone' => $this->customer?->user?->phone,
                'email' => $this->customer?->user?->email,
            ]),
            'service' => $this->whenLoaded('service', fn () => [
                'id' => $this->service?->id,
                'name' => $this->service?->name,
                'slug' => $this->service?->slug,
            ]),
            'services' => $this->whenLoaded('services', fn () => $this->services->map(fn ($service) => [
                'id' => $service->id,
                'name' => $service->name,
                'slug' => $service->slug,
                'duration_hours' => (float) $service->pivot->duration_hours,
                'price_per_hour' => $hidePrice ? null : (float) $service->pivot->price_per_hour,
                'line_total' => $hidePrice ? null : (float) $service->pivot->line_total,
            ])->values()),
            'cleaner' => $this->whenLoaded('cleaner', fn () => $this->cleaner ? [
                'id' => $this->cleaner->id,
                'name' => $this->cleaner->user?->name,
                'phone' => $this->cleaner->user?->phone,
                'avatar_url' => $this->cleaner->user?->avatar_path ? asset('storage/'.$this->cleaner->user->avatar_path) : null,
                'bio' => $this->cleaner->bio,
                'rating_avg' => (float) $this->cleaner->rating_avg,
                'rating_count' => (int) $this->cleaner->rating_count,
                'completed_jobs_count' => (int) $this->cleaner->completed_jobs_count,
                'skills' => $this->cleaner->relationLoaded('services')
                    ? $this->cleaner->services->map(fn ($service) => ['id' => $service->id, 'name' => $service->name])->values()
                    : null,
                'reviews' => $this->cleaner->relationLoaded('reviews')
                    ? $this->cleaner->reviews->map(fn ($review) => [
                        'id' => $review->id,
                        'rating' => (int) $review->rating,
                        'comment' => $review->comment,
                        'author' => $review->customer?->user?->name,
                        'created_at' => $review->created_at?->toDateString(),
                    ])->values()
                    : null,
            ] : null),
            'cleaners' => $this->whenLoaded('cleaners', fn () => $this->cleaners->map(fn ($cleaner) => [
                'id' => $cleaner->id,
                'name' => $cleaner->user?->name,
                'phone' => $cleaner->user?->phone,
                'avatar_url' => $cleaner->user?->avatar_path ? asset('storage/'.$cleaner->user->avatar_path) : null,
            ])->values()),
            'address' => new AddressResource($this->whenLoaded('address')),
            'photos' => JobPhotoResource::collection($this->whenLoaded('photos')),
            'review' => new ReviewResource($this->whenLoaded('review')),
            'status_history' => BookingStatusHistoryResource::collection($this->whenLoaded('statusHistory')),

            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
