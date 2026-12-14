<?php

namespace App\Http\Controllers\Api\V1\Public;

use App\Enums\BookingSource;
use App\Enums\UserRole;
use App\Http\Concerns\ApiResponses;
use App\Http\Controllers\Controller;
use App\Http\Requests\Customer\CancelBookingRequest;
use App\Http\Requests\Customer\RescheduleBookingRequest;
use App\Http\Requests\Public\StoreGuestBookingRequest;
use App\Http\Resources\BookingResource;
use App\Models\Address;
use App\Models\Booking;
use App\Models\Customer;
use App\Models\User;
use App\Services\BookingService;
use App\Services\SettingsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * One-off bookings placed by guests who do not want an account. The confirmation
 * email carries an unguessable token that lets them view, reschedule and cancel
 * the booking without ever signing in.
 */
class GuestBookingController extends Controller
{
    use ApiResponses;

    public function __construct(
        private readonly BookingService $bookings,
        private readonly SettingsService $settings,
    ) {}

    public function store(StoreGuestBookingRequest $request): JsonResponse
    {
        if (! $this->settings->bool('accepting_bookings', true)) {
            return $this->message('We are not accepting new bookings at the moment. Please try again later.', 503);
        }

        $validated = $request->validated();

        // One transaction so a failed booking rule (lead time, business hours…)
        // rolls back the silently-created guest account and address too.
        $booking = DB::transaction(function () use ($validated) {
            $user = $this->resolveGuestUser($validated);
            $customer = $this->resolveCustomer($user, $validated);
            $address = $this->createAddress($customer, $validated['address']);

            $data = $validated;
            $data['customer_id'] = $customer->id;
            $data['address_id'] = $address->id;
            $data['guest_token'] = Str::random(48);

            // Guests play by the same lead-time / business-hours rules as customers.
            return $this->bookings->create($data, $user, BookingSource::Website, enforceCustomerRules: true);
        });

        return $this->created(
            new BookingResource($booking->load(['service', 'services', 'cleaner.user', 'address'])),
            'Booking placed. Check your email for a link to view or change it.',
        );
    }

    public function show(string $token): JsonResponse
    {
        $booking = $this->resolveBooking($token);

        $booking->load([
            'service', 'services', 'cleaner.user', 'cleaner.services', 'address', 'review',
            'cleaner.reviews' => fn ($q) => $q->where('is_published', true)->with('customer.user')->latest()->limit(5),
        ]);

        return $this->ok(new BookingResource($booking));
    }

    public function reschedule(RescheduleBookingRequest $request, string $token): JsonResponse
    {
        $booking = $this->resolveBooking($token);

        $booking = $this->bookings->requestReschedule(
            $booking,
            $request->string('scheduled_date'),
            $request->string('start_time'),
            $request->filled('duration_hours') ? (float) $request->input('duration_hours') : null,
            $this->actorFor($booking),
            $request->input('reason'),
        );

        return $this->ok(new BookingResource($booking), 'Reschedule request submitted. We will confirm it shortly.');
    }

    public function cancel(CancelBookingRequest $request, string $token): JsonResponse
    {
        $booking = $this->resolveBooking($token);

        $booking = $this->bookings->cancel($booking, $request->input('reason'), $this->actorFor($booking), enforceCustomerRules: true);

        return $this->ok(new BookingResource($booking->load(['service', 'cleaner.user'])), 'Booking cancelled.');
    }

    private function resolveBooking(string $token): Booking
    {
        abort_if($token === '' || strlen($token) < 20, 404, 'Resource not found.');

        return Booking::where('guest_token', $token)->firstOrFail();
    }

    /**
     * The user who acts on the booking (the guest's own, possibly passwordless,
     * customer account), used for status history and notifications.
     */
    private function actorFor(Booking $booking): User
    {
        $user = $booking->customer?->user;

        abort_if($user === null, 404, 'Resource not found.');

        return $user;
    }

    /**
     * Find the account for this email, or silently create a passwordless guest
     * one. Existing customers who book as a guest keep their account.
     *
     * @param  array<string, mixed>  $data
     */
    private function resolveGuestUser(array $data): User
    {
        $user = User::where('email', $data['email'])->first();

        if ($user !== null) {
            return $user;
        }

        return User::create([
            'name' => $data['name'],
            'email' => $data['email'],
            'phone' => $data['phone'] ?? null,
            // A random secret the guest never sees; they manage the booking via
            // the emailed link, and can claim the account later via "forgot password".
            'password' => Str::random(40),
            'role' => UserRole::Customer,
            'is_active' => true,
        ]);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function resolveCustomer(User $user, array $data): Customer
    {
        return $user->customer ?? Customer::create([
            'user_id' => $user->id,
            'customer_since' => now()->toDateString(),
        ]);
    }

    /**
     * @param  array<string, mixed>  $fields
     */
    private function createAddress(Customer $customer, array $fields): Address
    {
        return $customer->addresses()->create([
            'label' => $fields['label'] ?? 'Booking address',
            'line1' => $fields['line1'],
            'line2' => $fields['line2'] ?? null,
            'suburb' => $fields['suburb'] ?? null,
            'city' => $fields['city'],
            'postal_code' => $fields['postal_code'] ?? null,
            'access_instructions' => $fields['access_instructions'] ?? null,
            'is_default' => $customer->addresses()->count() === 0,
        ]);
    }
}
