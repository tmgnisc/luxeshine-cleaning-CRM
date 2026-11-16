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
            'name' => ['sometimes', 'required', 'string', 'max:120'],
            'email' => ['sometimes', 'required', 'email', 'max:190', Rule::unique('users', 'email')->ignore($userId)],
            'phone' => ['nullable', 'string', 'max:30'],
            'customer_since' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'is_active' => ['boolean'],
            'addresses' => ['sometimes', 'array'],
            'addresses.*.id' => ['nullable', 'integer'],
            'addresses.*.label' => ['required_with:addresses', 'string', 'max:60'],
            'addresses.*.line1' => ['required_with:addresses', 'string', 'max:255'],
            'addresses.*.line2' => ['nullable', 'string', 'max:255'],
            'addresses.*.area' => ['required_with:addresses', 'string', 'max:120'],
            'addresses.*.city' => ['required_with:addresses', 'string', 'max:120'],
            'addresses.*.access_instructions' => ['nullable', 'string', 'max:1000'],
            'addresses.*.is_default' => ['boolean'],
        ];
    }
}
