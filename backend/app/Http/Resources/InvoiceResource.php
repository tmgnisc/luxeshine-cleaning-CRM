<?php

namespace App\Http\Resources;

use App\Models\Invoice;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin Invoice
 */
class InvoiceResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'number' => $this->number,
            'customer_id' => $this->customer_id,
            'customer_name' => $this->customer?->user?->name ?? $this->bill_to_name,
            'booking_id' => $this->booking_id,
            'booking_reference' => $this->whenLoaded('booking', fn () => $this->booking?->reference),
            'customer_po' => $this->customer_po,
            'issue_date' => $this->issue_date?->toDateString(),
            'due_date' => $this->due_date?->toDateString(),
            'tax_mode' => $this->tax_mode,
            'status' => $this->status,
            'display_status' => $this->displayStatus(),
            'bill_to_name' => $this->bill_to_name,
            'bill_to_email' => $this->bill_to_email,
            'bill_to_nzbn' => $this->bill_to_nzbn,
            'bill_to_address' => $this->bill_to_address,
            'subtotal' => (float) $this->subtotal,
            'gst_total' => (float) $this->gst_total,
            'total' => (float) $this->total,
            'amount_paid' => (float) $this->amount_paid,
            'balance_due' => $this->balanceDue(),
            'notes' => $this->notes,
            'items' => $this->whenLoaded('items', fn () => $this->items->map(fn ($item) => [
                'id' => $item->id,
                'booking_id' => $item->booking_id,
                'description' => $item->description,
                'quantity' => (float) $item->quantity,
                'unit_price' => (float) $item->unit_price,
                'gst_code' => $item->gst_code,
                'amount' => (float) $item->amount,
            ])->values()),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
