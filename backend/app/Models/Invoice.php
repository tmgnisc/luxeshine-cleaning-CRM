<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

#[Fillable([
    'number', 'customer_id', 'booking_id', 'customer_po', 'issue_date', 'due_date', 'tax_mode', 'status',
    'bill_to_name', 'bill_to_email', 'bill_to_nzbn', 'bill_to_address',
    'subtotal', 'gst_total', 'total', 'amount_paid', 'notes', 'created_by',
])]
class Invoice extends Model
{
    use SoftDeletes;

    public const GST_RATE = 0.15;

    protected function casts(): array
    {
        return [
            'issue_date' => 'date',
            'due_date' => 'date',
            'subtotal' => 'decimal:2',
            'gst_total' => 'decimal:2',
            'total' => 'decimal:2',
            'amount_paid' => 'decimal:2',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class)->withTrashed();
    }

    public function booking(): BelongsTo
    {
        return $this->belongsTo(Booking::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(InvoiceItem::class)->orderBy('position');
    }

    public function balanceDue(): float
    {
        return round(max(0, (float) $this->total - (float) $this->amount_paid), 2);
    }

    /** Display status: draft/sent/paid/void, plus "overdue" for unpaid invoices past due. */
    public function displayStatus(): string
    {
        if ($this->status === 'void' || $this->status === 'draft') {
            return $this->status;
        }
        if ($this->balanceDue() <= 0 && (float) $this->total > 0) {
            return 'paid';
        }
        if ($this->due_date !== null && $this->due_date->isBefore(today())) {
            return 'overdue';
        }

        return $this->status;
    }
}
