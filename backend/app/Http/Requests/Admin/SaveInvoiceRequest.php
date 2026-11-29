<?php

namespace App\Http\Requests\Admin;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class SaveInvoiceRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $invoiceId = $this->route('invoice')?->id;

        return [
            'number' => ['nullable', 'string', 'max:30', Rule::unique('invoices', 'number')->ignore($invoiceId)],
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'booking_id' => ['nullable', 'integer', 'exists:bookings,id'],
            'customer_po' => ['nullable', 'string', 'max:60'],
            'issue_date' => ['required', 'date'],
            'due_date' => ['required', 'date', 'after_or_equal:issue_date'],
            'tax_mode' => ['required', Rule::in(['exclusive', 'inclusive'])],
            'status' => ['sometimes', Rule::in(['draft', 'sent', 'paid', 'void'])],
            'amount_paid' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.description' => ['required', 'string', 'max:500'],
            'items.*.quantity' => ['nullable', 'numeric', 'min:0'],
            'items.*.unit_price' => ['required', 'numeric'],
            'items.*.gst_code' => ['required', Rule::in(['gst15', 'zero', 'exempt'])],
            'items.*.booking_id' => ['nullable', 'integer', 'exists:bookings,id'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function attributes(): array
    {
        return [
            'items.*.description' => 'line description',
            'items.*.unit_price' => 'line amount',
        ];
    }
}
