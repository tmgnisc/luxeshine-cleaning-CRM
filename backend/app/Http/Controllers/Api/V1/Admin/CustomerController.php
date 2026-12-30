<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\BookingStatus;
use App\Enums\UserRole;
use App\Http\Concerns\ApiResponses;
use App\Http\Concerns\HandlesBulkDeletion;
use App\Http\Concerns\HandlesResourceQueries;
use App\Http\Controllers\Controller;
use App\Http\Requests\Admin\StoreCustomerRequest;
use App\Http\Requests\Admin\UpdateCustomerRequest;
use App\Http\Resources\BookingResource;
use App\Http\Resources\CustomerListResource;
use App\Http\Resources\CustomerResource;
use App\Models\Customer;
use App\Models\User;
use App\Services\ActivityLogger;
use App\Services\CleanerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

class CustomerController extends Controller
{
    use ApiResponses, HandlesBulkDeletion, HandlesResourceQueries;

    public function __construct(
        private readonly ActivityLogger $activity,
        private readonly CleanerService $accounts,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $query = Customer::query()
            ->with('user')
            ->withCount(['bookings', 'addresses'])
            ->withSum(['bookings as lifetime_spend' => fn ($q) => $q->where('status', BookingStatus::Completed->value)], 'total_price')
            ->when($request->filled('search'), function ($q) use ($request) {
                $term = '%'.$request->string('search').'%';
                $q->where(fn ($w) => $w
                    ->whereHas('user', fn ($u) => $u->where('name', 'like', $term)->orWhere('email', 'like', $term)->orWhere('phone', 'like', $term))
                    ->orWhere('nzbn', 'like', $term)
                    ->orWhere('contact_person', 'like', $term)
                    ->orWhere('contact_id', 'like', $term)
                    ->orWhere('additional_emails', 'like', $term)
                    ->orWhere('additional_phones', 'like', $term));
            });

        $sortMap = [
            'spend' => 'lifetime_spend',
            'bookings' => 'bookings_count',
            'since' => 'customer_since',
            'lifetime_spend' => 'lifetime_spend',
            'bookings_count' => 'bookings_count',
            'customer_since' => 'customer_since',
            'created_at' => 'created_at',
        ];
        $sort = (string) $request->string('sort', '-created_at');
        $direction = str_starts_with($sort, '-') ? 'desc' : 'asc';
        $key = ltrim($sort, '-');

        if ($key === 'name') {
            $query->orderBy(User::select('name')->whereColumn('users.id', 'customers.user_id'), $direction);
        } else {
            $query->orderBy($sortMap[$key] ?? 'created_at', $direction);
        }
        // Stable tie-break so rows created in the same second (e.g. imports) keep insertion order.
        $query->orderBy('customers.id', $direction);

        return $this->paginated($query->paginate($this->perPage($request)), CustomerListResource::class);
    }

    public function store(StoreCustomerRequest $request): JsonResponse
    {
        $data = $request->validated();

        $existingUser = User::where('email', $data['email'])->first();

        if ($existingUser !== null && $existingUser->role !== UserRole::Customer) {
            throw ValidationException::withMessages([
                'email' => ['This email already belongs to a staff or admin account and cannot be used for a customer.'],
            ]);
        }

        $customer = DB::transaction(function () use ($data, $existingUser): Customer {
            // Reuse the existing login when this email already has a customer
            // account (a second office/house for the same person); otherwise
            // create a fresh login. The login identity stays 1 per email.
            $user = $existingUser ?? User::create([
                'name' => $data['name'],
                'email' => $data['email'],
                'phone' => $data['phone'] ?? null,
                'password' => Str::password(16),
                'role' => UserRole::Customer,
                'is_active' => true,
            ]);

            $customer = Customer::create([
                'user_id' => $user->id,
                'entity_type' => $data['entity_type'] ?? 'individual',
                'contact_person' => $data['contact_person'] ?? null,
                'nzbn' => $data['nzbn'] ?? null,
                'contact_id' => $data['contact_id'] ?? null,
                'additional_emails' => $data['additional_emails'] ?? null,
                'additional_phones' => $data['additional_phones'] ?? null,
                'customer_since' => $data['customer_since'] ?? now()->toDateString(),
                'notes' => $data['notes'] ?? null,
            ]);

            foreach ($data['addresses'] ?? [] as $i => $address) {
                $customer->addresses()->create([
                    ...$address,
                    'is_default' => $address['is_default'] ?? ($i === 0),
                ]);
            }

            return $customer;
        });

        // Only invite a brand-new login; a reused account already has credentials.
        if ($request->boolean('send_invite') && $existingUser === null) {
            $this->accounts->sendInvite($customer->user, 'customer');
        }

        $this->activity->log('customer.created', $customer, ['name' => $customer->user->name]);

        return $this->created(new CustomerResource($customer->load(['user', 'addresses'])), 'Customer created.');
    }

    public function show(Customer $customer): JsonResponse
    {
        $customer->load(['user', 'addresses'])
            ->loadCount('bookings')
            ->loadSum(['bookings as lifetime_spend' => fn ($q) => $q->where('status', BookingStatus::Completed->value)], 'total_price');

        return $this->ok(new CustomerResource($customer));
    }

    /**
     * Re-send the account activation (set-password) link to a customer. Works
     * at any time: it issues a fresh password-reset token and emails the invite,
     * whether or not the customer has set a password yet.
     */
    public function resendInvite(Customer $customer): JsonResponse
    {
        $user = $customer->user;

        if ($user === null) {
            return $this->message('This customer has no login account to activate.', 422);
        }

        $this->accounts->sendInvite($user, 'customer');
        $this->activity->log('customer.invite_resent', $customer);

        return $this->ok(null, 'Activation link sent to '.$user->email.'.');
    }

    public function update(UpdateCustomerRequest $request, Customer $customer): JsonResponse
    {
        $data = $request->validated();
        $user = $customer->user;

        $user->fill(array_filter([
            'name' => $data['name'] ?? null,
            'email' => $data['email'] ?? null,
        ], fn ($v) => $v !== null));
        if (array_key_exists('phone', $data)) {
            $user->phone = $data['phone'];
        }
        if (array_key_exists('is_active', $data)) {
            $user->is_active = $data['is_active'];
        }
        $user->save();

        $customer->fill(array_filter([
            'customer_since' => $data['customer_since'] ?? null,
        ], fn ($v) => $v !== null));
        foreach (['entity_type', 'contact_person', 'nzbn', 'contact_id', 'additional_emails', 'additional_phones', 'notes'] as $field) {
            if (array_key_exists($field, $data)) {
                $customer->{$field} = $data[$field];
            }
        }
        $customer->save();

        if (array_key_exists('addresses', $data)) {
            $this->syncAddresses($customer, $data['addresses']);
        }

        $this->activity->log('customer.updated', $customer, $customer->getChanges());

        return $this->ok(new CustomerResource($customer->load(['user', 'addresses'])), 'Customer updated.');
    }

    /**
     * Create or update the customer's addresses from the admin form.
     *
     * Rows carrying an `id` that belongs to this customer are updated in place;
     * others are created. An address flagged default demotes the rest so only
     * one default ever remains. Omitted addresses are left untouched (historical
     * bookings reference them via their address snapshot).
     *
     * @param  array<int, array<string, mixed>>  $addresses
     */
    private function syncAddresses(Customer $customer, array $addresses): void
    {
        foreach ($addresses as $address) {
            $payload = [
                'label' => $address['label'],
                'line1' => $address['line1'],
                'line2' => $address['line2'] ?? null,
                'suburb' => $address['suburb'] ?? null,
                'city' => $address['city'],
                'postal_code' => $address['postal_code'] ?? null,
                'access_instructions' => $address['access_instructions'] ?? null,
            ];

            $existing = ! empty($address['id'])
                ? $customer->addresses()->whereKey($address['id'])->first()
                : null;

            if ($existing !== null) {
                $existing->update($payload);
                $model = $existing;
            } else {
                $model = $customer->addresses()->create($payload);
            }

            if ($address['is_default'] ?? false) {
                $customer->addresses()->whereKeyNot($model->id)->update(['is_default' => false]);
                $model->update(['is_default' => true]);
            }
        }
    }

    public function destroy(Customer $customer): JsonResponse
    {
        $user = $customer->user;
        $customer->delete();
        // Free the login (and its email) when no other live profile uses it.
        $user?->releaseIfProfileless();
        $this->activity->log('customer.deleted', $customer);

        return $this->message('Customer removed.');
    }

    public function bulkDestroy(Request $request): JsonResponse
    {
        $ids = $this->validateBulkIds($request, 'customers');

        $result = $this->runBulkDelete(
            Customer::with('user')->whereIn('id', $ids)->get(),
            function (Customer $customer): ?string {
                $user = $customer->user;
                $customer->delete();
                $user?->releaseIfProfileless();

                return null;
            },
        );

        $this->activity->log('customer.bulk_deleted', null, $result);

        return $this->ok($result, "Removed {$result['deleted']} customer(s).");
    }

    public function bookings(Request $request, Customer $customer): JsonResponse
    {
        $bookings = $customer->bookings()
            ->with(['service', 'cleaner.user'])
            ->latest('scheduled_date')
            ->paginate($this->perPage($request));

        return $this->paginated($bookings, BookingResource::class);
    }

    public function export(Request $request): StreamedResponse
    {
        $customers = Customer::query()
            ->with('user')
            ->withCount('bookings')
            ->withSum(['bookings as lifetime_spend' => fn ($q) => $q->where('status', BookingStatus::Completed->value)], 'total_price')
            ->when($request->filled('search'), function ($q) use ($request) {
                $term = '%'.$request->string('search').'%';
                $q->where(fn ($w) => $w
                    ->whereHas('user', fn ($u) => $u->where('name', 'like', $term)->orWhere('email', 'like', $term)->orWhere('phone', 'like', $term))
                    ->orWhere('nzbn', 'like', $term)
                    ->orWhere('contact_person', 'like', $term)
                    ->orWhere('contact_id', 'like', $term)
                    ->orWhere('additional_emails', 'like', $term)
                    ->orWhere('additional_phones', 'like', $term));
            })
            ->orderByDesc('created_at')
            ->get();

        $filename = 'customers-'.now()->format('Y-m-d').'.csv';

        return response()->streamDownload(function () use ($customers) {
            $handle = fopen('php://output', 'w');
            fputcsv($handle, ['Type', 'Name', 'Contact person', 'Email', 'Phone', 'Other emails', 'Other phones', 'NZBN', 'Contact ID', 'Customer since', 'Bookings', 'Lifetime spend', 'Notes']);

            foreach ($customers as $customer) {
                fputcsv($handle, [
                    $customer->entity_type,
                    $customer->user?->name,
                    $customer->contact_person,
                    $customer->user?->email,
                    $customer->user?->phone,
                    implode('; ', $customer->additional_emails ?? []),
                    implode('; ', $customer->additional_phones ?? []),
                    $customer->nzbn,
                    $customer->contact_id,
                    $customer->customer_since?->toDateString(),
                    (int) ($customer->bookings_count ?? 0),
                    (float) ($customer->lifetime_spend ?? 0),
                    $customer->notes,
                ]);
            }

            fclose($handle);
        }, $filename, ['Content-Type' => 'text/csv']);
    }
}
