<?php

namespace App\Http\Requests\Admin;

use App\Enums\OpportunityStage;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class MoveOpportunityStageRequest extends FormRequest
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
            'stage' => ['required', Rule::in(OpportunityStage::values())],
            'lost_reason' => ['nullable', 'string', 'max:255'],
        ];
    }
}
