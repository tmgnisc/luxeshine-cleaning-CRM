<?php

namespace App\Http\Requests\Admin;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreBookingRequest extends FormRequest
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
        return [
            'booking_type' => ['sometimes', Rule::in(['work', 'quote'])],
            'customer_id' => ['required', 'integer', Rule::exists('customers', 'id')],
            'service_id' => ['required_without:service_ids', 'nullable', 'integer', Rule::exists('services', 'id')],
            'service_ids' => ['required_without:service_id', 'array', 'min:1'],
            'service_ids.*' => ['integer', Rule::exists('services', 'id')],
            'cleaner_id' => ['nullable', 'integer', Rule::exists('cleaners', 'id')],
            'cleaner_ids' => ['nullable', 'array'],
            'cleaner_ids.*' => ['integer', Rule::exists('cleaners', 'id')],
            'address_id' => ['nullable', 'integer', Rule::exists('addresses', 'id')],
            'scheduled_date' => ['required', 'date'],
            'start_time' => ['required', 'date_format:H:i'],
            'duration_hours' => ['required', 'numeric', 'min:0.5', 'max:24'],
            'price_type' => ['sometimes', Rule::in(['hourly', 'fixed', 'estimate', 'tbd'])],
            'total_price' => ['nullable', 'numeric', 'min:0'],
            'allow_unavailable' => ['sometimes', 'boolean'],
            'customer_notes' => ['nullable', 'string', 'max:2000'],
            'internal_notes' => ['nullable', 'string', 'max:2000'],
        ];
    }
}
