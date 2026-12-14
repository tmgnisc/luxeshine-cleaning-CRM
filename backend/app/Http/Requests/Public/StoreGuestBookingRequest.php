<?php

namespace App\Http\Requests\Public;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreGuestBookingRequest extends FormRequest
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
            // Guest contact details — no account required.
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email', 'max:255'],
            'phone' => ['nullable', 'string', 'max:30'],

            // What they are booking.
            'service_id' => ['required_without:service_ids', 'nullable', 'integer', Rule::exists('services', 'id')->where('is_live', true)],
            'service_ids' => ['required_without:service_id', 'array', 'min:1'],
            'service_ids.*' => ['integer', Rule::exists('services', 'id')->where('is_live', true)],
            'scheduled_date' => ['required', 'date', 'after_or_equal:today'],
            'start_time' => ['required', 'date_format:H:i'],
            'duration_hours' => ['required', 'numeric', 'min:0.5', 'max:24'],
            'customer_notes' => ['nullable', 'string', 'max:2000'],

            // Where the clean takes place.
            'address.label' => ['nullable', 'string', 'max:60'],
            'address.line1' => ['required', 'string', 'max:255'],
            'address.line2' => ['nullable', 'string', 'max:255'],
            'address.suburb' => ['nullable', 'string', 'max:120'],
            'address.city' => ['required', 'string', 'max:120'],
            'address.postal_code' => ['nullable', 'string', 'max:12'],
            'address.access_instructions' => ['nullable', 'string', 'max:1000'],
        ];
    }
}
