<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable([
    'name', 'source', 'location', 'customer_id', 'fixed_rate', 'photos_required', 'sort_order', 'url', 'is_active',
    'last_synced_at', 'last_sync_status', 'last_sync_message', 'events_count',
])]
class CalendarFeed extends Model
{
    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'photos_required' => 'boolean',
            'fixed_rate' => 'decimal:2',
            'sort_order' => 'integer',
            'last_synced_at' => 'datetime',
            'events_count' => 'integer',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function events(): HasMany
    {
        return $this->hasMany(CalendarEvent::class);
    }
}
