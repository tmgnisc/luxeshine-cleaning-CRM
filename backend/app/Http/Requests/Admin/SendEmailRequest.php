<?php

namespace App\Http\Requests\Admin;

use Illuminate\Foundation\Http\FormRequest;

class SendEmailRequest extends FormRequest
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
            'to' => ['required', 'array', 'min:1', 'max:50'],
            'to.*' => ['required', 'email:rfc', 'distinct'],
            'cc' => ['nullable', 'array', 'max:50'],
            'cc.*' => ['required', 'email:rfc', 'distinct'],
            'subject' => ['required', 'string', 'max:255'],
            'body' => ['required', 'string', 'max:20000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'to.required' => 'Add at least one recipient.',
            'to.*.email' => 'One of the recipient addresses is not a valid email.',
            'cc.*.email' => 'One of the CC addresses is not a valid email.',
        ];
    }
}
