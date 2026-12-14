<?php

namespace App\Http\Requests\Admin;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateCustomerRequest extends FormRequest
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
        $userId = $this->route('customer')?->user_id;

        return [
            'entity_type' => ['sometimes', 'in:individual,company'],
            'name' => ['sometimes', 'required', 'string', 'max:120'],
            'contact_person' => ['nullable', 'string', 'max:120'],
            'nzbn' => ['nullable', 'regex:/^\d{13}$/'],
            'contact_id' => ['nullable', 'string', 'max:60'],
            'additional_emails' => ['nullable', 'array', 'max:10'],
            'additional_emails.*' => ['email', 'max:190', 'distinct'],
            'additional_phones' => ['nullable', 'array', 'max:10'],
            'additional_phones.*' => ['string', 'max:30', 'distinct'],
            'email' => ['sometimes', 'required', 'email', 'max:190', Rule::unique('users', 'email')->ignore($userId)->whereNull('deleted_at')],
            'phone' => ['nullable', 'string', 'max:30'],
            'customer_since' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'is_active' => ['boolean'],
            'addresses' => ['sometimes', 'array'],
            'addresses.*.id' => ['nullable', 'integer'],
            'addresses.*.label' => ['required_with:addresses', 'string', 'max:60'],
            'addresses.*.line1' => ['required_with:addresses', 'string', 'max:255'],
            'addresses.*.line2' => ['nullable', 'string', 'max:255'],
            'addresses.*.suburb' => ['nullable', 'string', 'max:120'],
            'addresses.*.city' => ['required_with:addresses', 'string', 'max:120'],
            'addresses.*.postal_code' => ['nullable', 'string', 'max:12'],
            'addresses.*.access_instructions' => ['nullable', 'string', 'max:1000'],
            'addresses.*.is_default' => ['boolean'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return ['nzbn.regex' => 'The NZBN must be exactly 13 digits.'];
    }

    protected function prepareForValidation(): void
    {
        foreach (['additional_emails', 'additional_phones'] as $field) {
            if (is_array($this->input($field))) {
                $this->merge([$field => array_values(array_filter(
                    array_map(fn ($v) => is_string($v) ? trim($v) : $v, $this->input($field)),
                    fn ($v) => $v !== null && $v !== '',
                ))]);
            }
        }

        if ($this->filled('nzbn')) {
            $this->merge(['nzbn' => preg_replace('/\s+/', '', (string) $this->input('nzbn'))]);
        }
    }
}
