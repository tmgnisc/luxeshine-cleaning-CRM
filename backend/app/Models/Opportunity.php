<?php

namespace App\Models;

use App\Enums\OpportunitySource;
use App\Enums\OpportunityStage;
use Database\Factories\OpportunityFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

#[Fillable([
    'reference', 'customer_id', 'booking_id', 'service_id', 'assigned_to',
    'contact_name', 'contact_email', 'contact_phone',
    'title', 'stage', 'value', 'source',
    'gclid', 'fbclid', 'ttclid',
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'landing_page', 'referrer',
    'notes', 'lost_reason',
    'first_response_at', 'won_at', 'lost_at',
])]
class Opportunity extends Model
{
    /** @use HasFactory<OpportunityFactory> */
    use HasFactory, SoftDeletes;

    protected function casts(): array
    {
        return [
            'stage' => OpportunityStage::class,
            'source' => OpportunitySource::class,
            'value' => 'decimal:2',
            'first_response_at' => 'datetime',
            'won_at' => 'datetime',
            'lost_at' => 'datetime',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function booking(): BelongsTo
    {
        return $this->belongsTo(Booking::class);
    }

    public function service(): BelongsTo
    {
        return $this->belongsTo(Service::class);
    }

    public function assignee(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_to');
    }

    /**
     * Opportunities created within the current calendar month.
     *
     * @param  Builder<Opportunity>  $query
     */
    public function scopeThisMonth($query): void
    {
        $query->whereBetween('created_at', [now()->startOfMonth(), now()->endOfMonth()]);
    }
}
