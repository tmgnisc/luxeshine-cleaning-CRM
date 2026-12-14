<?php

namespace App\Services;

use App\Models\Customer;
use App\Models\Invoice;
use Illuminate\Support\Facades\DB;

class InvoiceService
{
    public function __construct(private readonly SettingsService $settings) {}

    /** Next sequential invoice number, zero-padded to 4 digits ("0001", "0002", …). */
    public function nextNumber(): string
    {
        $max = Invoice::withTrashed()
            ->pluck('number')
            ->map(fn ($n) => ctype_digit((string) $n) ? (int) $n : 0)
            ->max() ?? 0;

        return str_pad((string) ($max + 1), 4, '0', STR_PAD_LEFT);
    }

    public function defaultDueDays(): int
    {
        return max(0, $this->settings->int('invoice_due_days', 7));
    }

    /**
     * Create or update an invoice and its lines from validated input.
     *
     * @param  array<string, mixed>  $data
     */
    public function save(array $data, ?Invoice $invoice = null, ?int $userId = null): Invoice
    {
        return DB::transaction(function () use ($data, $invoice, $userId): Invoice {
            $customer = Customer::with(['user', 'addresses'])->findOrFail($data['customer_id']);
            $taxMode = $data['tax_mode'] ?? $invoice?->tax_mode ?? 'exclusive';

            $lines = [];
            $subtotal = 0.0;
            $gst = 0.0;
            foreach (array_values($data['items']) as $i => $item) {
                $qty = (float) ($item['quantity'] ?? 1);
                $unit = (float) $item['unit_price'];
                $code = $item['gst_code'] ?? 'gst15';
                $amount = round($qty * $unit, 2);
                [$net, $tax] = $this->split($amount, $code, $taxMode);
                $subtotal += $net;
                $gst += $tax;

                $lines[] = [
                    'booking_id' => $item['booking_id'] ?? null,
                    'description' => $item['description'],
                    'quantity' => $qty,
                    'unit_price' => $unit,
                    'gst_code' => $code,
                    'amount' => $amount,
                    'position' => $i,
                ];
            }

            $subtotal = round($subtotal, 2);
            $gst = round($gst, 2);
            $total = round($subtotal + $gst, 2);

            $attributes = [
                'customer_id' => $customer->id,
                'booking_id' => $data['booking_id'] ?? null,
                'customer_po' => $data['customer_po'] ?? null,
                'issue_date' => $data['issue_date'],
                'due_date' => $data['due_date'],
                'tax_mode' => $taxMode,
                'notes' => $data['notes'] ?? null,
                'amount_paid' => round((float) ($data['amount_paid'] ?? 0), 2),
                'subtotal' => $subtotal,
                'gst_total' => $gst,
                'total' => $total,
                ...$this->billTo($customer),
            ];
            if (isset($data['status'])) {
                $attributes['status'] = $data['status'];
            }

            if ($invoice === null) {
                $invoice = Invoice::create([
                    ...$attributes,
                    'number' => $data['number'] ?? $this->nextNumber(),
                    'status' => $attributes['status'] ?? 'sent',
                    'created_by' => $userId,
                ]);
            } else {
                if (! empty($data['number'])) {
                    $attributes['number'] = $data['number'];
                }
                $invoice->update($attributes);
                $invoice->items()->delete();
            }

            $invoice->items()->createMany($lines);

            return $invoice->load('items');
        });
    }

    /**
     * Split a line amount into [net, gst] given its GST code and the invoice's tax mode.
     *
     * @return array{0: float, 1: float}
     */
    public function split(float $amount, string $code, string $taxMode): array
    {
        if ($code !== 'gst15') {
            return [$amount, 0.0];
        }
        if ($taxMode === 'inclusive') {
            $tax = $amount * Invoice::GST_RATE / (1 + Invoice::GST_RATE);

            return [$amount - $tax, $tax];
        }

        return [$amount, $amount * Invoice::GST_RATE];
    }

    /**
     * Snapshot of the billed party, so later customer edits don't rewrite issued invoices.
     *
     * @return array<string, string|null>
     */
    private function billTo(Customer $customer): array
    {
        $address = $customer->addresses->firstWhere('is_default', true) ?? $customer->addresses->first();
        $lines = [];
        if ($address) {
            $locality = trim(implode(', ', array_filter([$address->suburb, $address->city, $address->postal_code])));
            $lines = array_values(array_filter([$address->line1, $address->line2, $locality, 'New Zealand']));
        }

        return [
            'bill_to_name' => $customer->user?->name ?? 'Customer',
            'bill_to_email' => $customer->user?->email,
            'bill_to_nzbn' => $customer->nzbn,
            'bill_to_address' => $lines ? implode("\n", $lines) : null,
        ];
    }
}
