<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Concerns\ApiResponses;
use App\Http\Concerns\HandlesResourceQueries;
use App\Http\Controllers\Controller;
use App\Http\Requests\Admin\SendEmailRequest;
use App\Http\Resources\SentEmailResource;
use App\Mail\AdminComposedMail;
use App\Models\Cleaner;
use App\Models\Customer;
use App\Models\SentEmail;
use App\Services\ActivityLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Mail;
use Throwable;

class MailController extends Controller
{
    use ApiResponses, HandlesResourceQueries;

    public function __construct(
        private readonly ActivityLogger $activity,
    ) {}

    /**
     * A paginated history of emails sent from the admin dashboard, newest first.
     */
    public function index(Request $request): JsonResponse
    {
        $query = SentEmail::query()
            ->with('sender')
            ->when($request->filled('search'), function ($q) use ($request) {
                $term = '%'.$request->string('search').'%';
                $q->where(fn ($inner) => $inner
                    ->where('subject', 'like', $term)
                    ->orWhere('body', 'like', $term));
            })
            ->latest();

        return $this->paginated($query->paginate($this->perPage($request)), SentEmailResource::class);
    }

    /**
     * Compose and send an email, recording the result either way.
     */
    public function store(SendEmailRequest $request): JsonResponse
    {
        $data = $request->validated();
        $to = array_values(array_unique($data['to']));
        $cc = array_values(array_unique($data['cc'] ?? []));

        $record = new SentEmail([
            'sender_id' => $request->user()?->id,
            'to' => $to,
            'cc' => $cc,
            'subject' => $data['subject'],
            'body' => $data['body'],
        ]);

        try {
            Mail::to($to)->send(new AdminComposedMail($data['subject'], $data['body'], $cc));
            $record->status = 'sent';
            $record->sent_at = now();
        } catch (Throwable $e) {
            $record->status = 'failed';
            $record->error = $e->getMessage();
        }

        $record->save();
        $this->activity->log('email.sent', $record, ['status' => $record->status, 'to' => $to]);

        if ($record->status === 'failed') {
            return $this->ok(
                new SentEmailResource($record->load('sender')),
                'The email could not be delivered. It has been saved as failed.',
                502,
            );
        }

        return $this->created(
            new SentEmailResource($record->load('sender')),
            'Email sent.',
        );
    }

    /**
     * Customers and staff as quick-pick recipients for the compose form.
     */
    public function contacts(Request $request): JsonResponse
    {
        $term = $request->string('search')->toString();

        $customers = Customer::query()
            ->with('user:id,name,email')
            ->whereHas('user', fn ($q) => $q->whereNotNull('email'))
            ->when($term !== '', fn ($q) => $q->whereHas('user', fn ($u) => $u
                ->where('name', 'like', "%{$term}%")
                ->orWhere('email', 'like', "%{$term}%")))
            ->limit(50)
            ->get()
            ->map(fn (Customer $c) => [
                'name' => $c->user?->name,
                'email' => $c->user?->email,
                'type' => 'customer',
            ]);

        $staff = Cleaner::query()
            ->with('user:id,name,email')
            ->whereHas('user', fn ($q) => $q->whereNotNull('email'))
            ->when($term !== '', fn ($q) => $q->whereHas('user', fn ($u) => $u
                ->where('name', 'like', "%{$term}%")
                ->orWhere('email', 'like', "%{$term}%")))
            ->limit(50)
            ->get()
            ->map(fn (Cleaner $c) => [
                'name' => $c->user?->name,
                'email' => $c->user?->email,
                'type' => 'staff',
            ]);

        $contacts = $customers->concat($staff)
            ->filter(fn ($row) => ! empty($row['email']))
            ->unique('email')
            ->values();

        return $this->ok($contacts);
    }
}
