<?php

namespace App\Models;

use App\Enums\BookingSource;
use App\Enums\BookingStatus;
use App\Enums\JobPhotoType;
use Database\Factories\BookingFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

#[Fillable([
    'reference', 'booking_type', 'customer_id', 'service_id', 'cleaner_id', 'address_id', 'address_snapshot',
    'scheduled_date', 'start_time', 'duration_hours', 'end_time', 'price_per_hour', 'total_price',
    'price_overridden', 'price_type', 'photos_required', 'status', 'is_paid', 'paid_at', 'customer_notes', 'internal_notes',
    'cancellation_reason', 'cancelled_by', 'cancelled_at', 'started_at', 'completed_at',
    'work_started_at', 'work_ended_at',
    'reschedule_status', 'reschedule_date', 'reschedule_start_time', 'reschedule_duration_hours',
    'reschedule_reason', 'reschedule_requested_at',
    'reminder_sent_at', 'morning_reminder_sent_at', 'guest_token', 'source', 'created_by',
])]
class Booking extends Model
{
    public const TYPE_WORK = 'work';

    public const TYPE_QUOTE = 'quote';

    public const PRICE_HOURLY = 'hourly';

    public const PRICE_FIXED = 'fixed';

    public const PRICE_ESTIMATE = 'estimate';

    public const PRICE_TBD = 'tbd';

    /** @var list<string> */
    public const PRICE_TYPES = [self::PRICE_HOURLY, self::PRICE_FIXED, self::PRICE_ESTIMATE, self::PRICE_TBD];

    public const RESCHEDULE_NONE = 'none';

    public const RESCHEDULE_PENDING = 'pending';

    public const RESCHEDULE_APPROVED = 'approved';

    public const RESCHEDULE_REJECTED = 'rejected';

    /** @use HasFactory<BookingFactory> */
    use HasFactory, SoftDeletes;

    protected function casts(): array
    {
        return [
            'address_snapshot' => 'array',
            'scheduled_date' => 'date',
            'duration_hours' => 'decimal:1',
            'price_per_hour' => 'decimal:2',
            'total_price' => 'decimal:2',
            'price_overridden' => 'boolean',
            'photos_required' => 'boolean',
            'status' => BookingStatus::class,
            'source' => BookingSource::class,
            'is_paid' => 'boolean',
            'paid_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
            'work_started_at' => 'datetime',
            'work_ended_at' => 'datetime',
            'reschedule_date' => 'date',
            'reschedule_duration_hours' => 'decimal:1',
            'reschedule_requested_at' => 'datetime',
            'reminder_sent_at' => 'datetime',
            'morning_reminder_sent_at' => 'datetime',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function service(): BelongsTo
    {
        return $this->belongsTo(Service::class);
    }

    /**
     * All services on this booking. The singular `service` is the primary
     * (first) one, kept for backwards compatibility.
     */
    public function services(): BelongsToMany
    {
        return $this->belongsToMany(Service::class)
            ->withPivot(['duration_hours', 'price_per_hour', 'line_total'])
            ->withTimestamps();
    }

    public function cleaner(): BelongsTo
    {
        return $this->belongsTo(Cleaner::class);
    }

    /**
     * All cleaners assigned to this booking. The singular `cleaner` is the
     * primary (first) one, kept for backwards compatibility.
     */
    public function cleaners(): BelongsToMany
    {
        return $this->belongsToMany(Cleaner::class)->withTimestamps();
    }

    /**
     * Scope to bookings a cleaner is on, whether as the primary `cleaner_id` or
     * as one of several assigned cleaners.
     *
     * @param  Builder<Booking>  $query
     */
    public function scopeForCleaner($query, int $cleanerId): void
    {
        $query->where(function ($q) use ($cleanerId) {
            $q->where('cleaner_id', $cleanerId)
                ->orWhereHas('cleaners', fn ($c) => $c->where('cleaners.id', $cleanerId));
        });
    }

    public function isAssignedTo(int $cleanerId): bool
    {
        if ((int) $this->cleaner_id === $cleanerId) {
            return true;
        }

        return $this->cleaners()->where('cleaners.id', $cleanerId)->exists();
    }

    public function address(): BelongsTo
    {
        return $this->belongsTo(Address::class);
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function cancelledBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'cancelled_by');
    }

    public function statusHistory(): HasMany
    {
        return $this->hasMany(BookingStatusHistory::class)->orderByDesc('created_at');
    }

    public function review(): HasOne
    {
        return $this->hasOne(Review::class);
    }

    public function photos(): HasMany
    {
        return $this->hasMany(JobPhoto::class)->orderBy('created_at');
    }

    public function hasPhotoOfType(JobPhotoType $type): bool
    {
        if ($this->relationLoaded('photos')) {
            return $this->photos->contains('type', $type);
        }

        return $this->photos()->where('type', $type->value)->exists();
    }

    /**
     * Normalise the "H:i" start time for comparisons.
     */
    public function startMinutes(): int
    {
        return $this->timeToMinutes((string) $this->start_time);
    }

    public function endMinutes(): int
    {
        return $this->timeToMinutes((string) $this->end_time);
    }

    private function timeToMinutes(string $time): int
    {
        [$h, $m] = array_pad(explode(':', $time), 2, '0');

        return ((int) $h * 60) + (int) $m;
    }
}
