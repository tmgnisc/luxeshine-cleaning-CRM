<?php

namespace App\Http\Requests\Admin;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class AssignCleanerRequest extends FormRequest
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
            'cleaner_id' => ['nullable', 'integer', Rule::exists('cleaners', 'id')],
            'cleaner_ids' => ['nullable', 'array'],
            'cleaner_ids.*' => ['integer', Rule::exists('cleaners', 'id')],
            // When true, assign the chosen cleaner(s) even if they fail the
            // eligibility checks (outside working hours, missing skill, etc.).
            'allow_unavailable' => ['sometimes', 'boolean'],
        ];
    }
}
