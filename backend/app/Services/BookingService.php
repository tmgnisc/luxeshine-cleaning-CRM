<?php

namespace App\Services;

use App\Enums\BookingSource;
use App\Enums\BookingStatus;
use App\Models\Address;
use App\Models\Booking;
use App\Models\BookingStatusHistory;
use App\Models\Cleaner;
use App\Models\Service;
use App\Models\User;
use Carbon\Carbon;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class BookingService
{
    public function __construct(
        private readonly SettingsService $settings,
        private readonly CleanerAvailabilityService $availability,
        private readonly BookingNotifier $notifier,
    ) {}

    /**
     * Create a booking from already-validated input.
     *
     * @param  array<string, mixed>  $data
     */
    public function create(array $data, User $actor, BookingSource $source, bool $enforceCustomerRules): Booking
    {
        $selection = $this->resolveServiceSelection($data);
        $services = $selection['services'];
        $primary = $services->first();

        $date = Carbon::parse($data['scheduled_date']);
        $startTime = $this->normalizeTime($data['start_time']);
        $duration = isset($data['duration_hours']) ? (float) $data['duration_hours'] : $selection['default_duration'];

        $isQuote = ($data['booking_type'] ?? Booking::TYPE_WORK) === Booking::TYPE_QUOTE;

        foreach ($services as $service) {
            $this->assertServiceBookable($service, $enforceCustomerRules);
        }
        // A quote visit is a short site inspection, so the service's job-length limits don't apply.
        if (! $isQuote) {
            $this->assertDurationWithinCombinedBounds($selection['min_duration'], $selection['max_duration'], $duration);
        }
        $this->assertWithinBusinessHours($startTime, $duration);

        if ($enforceCustomerRules) {
            $this->assertLeadTime($date, $startTime);
        }

        $address = isset($data['address_id']) ? Address::find($data['address_id']) : null;
        $pricePerHour = $selection['blended_rate'];
        // Exact sum of line totals at the default duration; scale by the blended
        // rate only when the duration differs (avoids cent drift).
        $computed = abs($duration - $selection['default_duration']) < 0.001
            ? $selection['default_total']
            : round($pricePerHour * $duration, 2);

        // Customers always book at the hourly rate; only staff pick a pricing mode.
        $priceType = $enforceCustomerRules
            ? Booking::PRICE_HOURLY
            : (in_array($data['price_type'] ?? null, Booking::PRICE_TYPES, true) ? $data['price_type'] : Booking::PRICE_HOURLY);

        [$total, $overridden] = $this->resolvePrice($priceType, $computed, $data, $enforceCustomerRules);

        // Quote visits are free; the quoted price is agreed afterwards.
        if ($isQuote) {
            $total = 0.0;
            $overridden = true;
        }

        $booking = DB::transaction(function () use ($data, $services, $primary, $date, $startTime, $duration, $address, $pricePerHour, $total, $overridden, $priceType, $actor, $source, $isQuote) {
            $booking = Booking::create([
                'reference' => $this->generateReference(),
                'booking_type' => $isQuote ? Booking::TYPE_QUOTE : Booking::TYPE_WORK,
                'customer_id' => $data['customer_id'],
                'service_id' => $primary->id,
                'cleaner_id' => null,
                'address_id' => $address?->id,
                'address_snapshot' => $address?->toSnapshot(),
                'scheduled_date' => $date->toDateString(),
                'start_time' => $startTime,
                'duration_hours' => $duration,
                'end_time' => $this->endTime($startTime, $duration),
                'price_per_hour' => $pricePerHour,
                'total_price' => $total,
                'price_overridden' => $overridden,
                'price_type' => $priceType,
                'photos_required' => $data['photos_required'] ?? true,
                'status' => BookingStatus::Pending,
                'customer_notes' => $data['customer_notes'] ?? null,
                'internal_notes' => $data['internal_notes'] ?? null,
                // Set for guest (no-account) one-off bookings so the confirmation
                // email can link straight to a self-service management page.
                'guest_token' => $data['guest_token'] ?? null,
                'source' => $source,
                'created_by' => $actor->id,
            ]);

            $booking->services()->attach($this->servicePivot($services));

            $this->recordHistory($booking, null, BookingStatus::Pending, $actor, 'Booking created.');

            return $booking;
        });

        // Optional cleaner assignment on admin creation (one or several). Staff
        // may override eligibility (e.g. assign outside default working hours).
        $cleanerIds = $this->resolveCleanerIds($data);
        if (! $enforceCustomerRules && $cleanerIds !== []) {
            $this->assignCleaners($booking, $cleanerIds, $actor, validate: ! ($data['allow_unavailable'] ?? false));
        }

        $booking->load(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user']);
        $this->notifier->customer($booking, 'booking_received');
        $this->notifier->admins($booking, 'admin_new_booking');

        return $booking;
    }

    /**
     * Clone an existing booking onto a (usually new) date, copying its
     * customer, services, pricing, notes and — when asked — the cleaner
     * assignment. The copy always starts fresh as a pending, unpaid booking
     * so the same job can be rebooked for another date in one click.
     */
    public function duplicate(
        Booking $source,
        User $actor,
        ?string $scheduledDate = null,
        ?string $startTime = null,
        bool $copyCleaners = true,
    ): Booking {
        $source->loadMissing(['services', 'cleaners']);

        $duration = (float) $source->duration_hours;
        $start = $startTime !== null ? $this->normalizeTime($startTime) : substr((string) $source->start_time, 0, 5);
        $date = $scheduledDate !== null ? Carbon::parse($scheduledDate) : $source->scheduled_date->copy();

        $booking = DB::transaction(function () use ($source, $actor, $date, $start, $duration) {
            $copy = $source->replicate([
                'reference', 'cleaner_id', 'status', 'is_paid', 'paid_at',
                'cancellation_reason', 'cancelled_by', 'cancelled_at', 'started_at', 'completed_at',
                'reschedule_status', 'reschedule_date', 'reschedule_start_time',
                'reschedule_duration_hours', 'reschedule_reason', 'reschedule_requested_at',
                'reminder_sent_at', 'morning_reminder_sent_at', 'guest_token', 'created_by',
            ]);
            $copy->reference = $this->generateReference();
            $copy->status = BookingStatus::Pending;
            $copy->is_paid = false;
            $copy->cleaner_id = null;
            $copy->scheduled_date = $date->toDateString();
            $copy->start_time = $start;
            $copy->end_time = $this->endTime($start, $duration);
            $copy->created_by = $actor->id;
            $copy->save();

            // Copy the exact service lines so any custom pricing carries over.
            $pivot = [];
            foreach ($source->services as $service) {
                $pivot[$service->id] = [
                    'duration_hours' => $service->pivot->duration_hours,
                    'price_per_hour' => $service->pivot->price_per_hour,
                    'line_total' => $service->pivot->line_total,
                ];
            }
            if ($pivot !== []) {
                $copy->services()->attach($pivot);
            }

            $this->recordHistory($copy, null, BookingStatus::Pending, $actor, 'Duplicated from '.$source->reference.'.');

            return $copy;
        });

        if ($copyCleaners) {
            $cleanerIds = $source->cleaners->pluck('id')->map(fn ($id): int => (int) $id)->all();
            if ($cleanerIds === [] && $source->cleaner_id !== null) {
                $cleanerIds = [(int) $source->cleaner_id];
            }
            if ($cleanerIds !== []) {
                // Skip availability checks — staff can reassign the copy later.
                $this->assignCleaners($booking, $cleanerIds, $actor, validate: false);
            }
        }

        $booking->load(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user']);

        return $booking;
    }

    /**
     * Resolve the booking total and whether it counts as a manual override for
     * the chosen pricing mode.
     *
     * @param  array<string, mixed>  $data
     * @return array{0: float, 1: bool} [total, overridden]
     */
    private function resolvePrice(string $priceType, float $computed, array $data, bool $enforceCustomerRules): array
    {
        $provided = isset($data['total_price']) && $data['total_price'] !== null
            ? round((float) $data['total_price'], 2)
            : null;

        return match ($priceType) {
            // Price is agreed only once the work is done.
            Booking::PRICE_TBD => [0.0, false],
            // A flat, customer-specific price the admin sets by hand.
            Booking::PRICE_FIXED => [$provided ?? $computed, true],
            // A non-binding figure; flagged as overridden only if typed by hand.
            Booking::PRICE_ESTIMATE => [$provided ?? $computed, $provided !== null && abs($provided - $computed) >= 0.001],
            // Hourly: rate x hours, overridable by staff.
            default => (! $enforceCustomerRules && $provided !== null && abs($provided - $computed) >= 0.001)
                ? [$provided, true]
                : [$computed, false],
        };
    }

    /**
     * Normalise the selected services (one or many) into the collection plus the
     * summed defaults used to price and size the booking.
     *
     * @param  array<string, mixed>  $data
     * @return array{services: Collection<int, Service>, default_duration: float, blended_rate: float, min_duration: float, max_duration: float}
     */
    private function resolveServiceSelection(array $data): array
    {
        $ids = $data['service_ids'] ?? (isset($data['service_id']) ? [$data['service_id']] : []);
        $ids = array_values(array_unique(array_map('intval', (array) $ids)));

        if ($ids === []) {
            throw ValidationException::withMessages(['service_ids' => ['Select at least one service.']]);
        }

        $byId = Service::whereIn('id', $ids)->get()->keyBy('id');
        /** @var Collection<int, Service> $services */
        $services = collect($ids)->map(fn ($id) => $byId->get($id))->filter()->values();

        if ($services->isEmpty()) {
            throw ValidationException::withMessages(['service_ids' => ['The selected services could not be found.']]);
        }

        $defaultDuration = (float) $services->sum(fn (Service $s) => (float) $s->default_duration_hours);
        $defaultTotal = (float) $services->sum(fn (Service $s) => (float) $s->price_per_hour * (float) $s->default_duration_hours);
        $blended = $defaultDuration > 0 ? round($defaultTotal / $defaultDuration, 2) : (float) $services->first()->price_per_hour;

        return [
            'services' => $services,
            'default_duration' => $defaultDuration,
            'default_total' => round($defaultTotal, 2),
            'blended_rate' => $blended,
            'min_duration' => (float) $services->sum(fn (Service $s) => (float) $s->min_duration_hours),
            'max_duration' => (float) $services->sum(fn (Service $s) => (float) $s->max_duration_hours),
        ];
    }

    /**
     * Resolve the service selection for an admin edit: the services, the new
     * primary service id, the blended hourly rate, and the default-duration
     * totals used to recompute an un-overridden price.
     *
     * @param  array<string, mixed>  $data
     * @return array{services: Collection<int, Service>, service_id: int, price_per_hour: float, default_duration: float, default_total: float}
     */
    public function resolveServicesForUpdate(array $data): array
    {
        $selection = $this->resolveServiceSelection($data);

        return [
            'services' => $selection['services'],
            'service_id' => (int) $selection['services']->first()->id,
            'price_per_hour' => $selection['blended_rate'],
            'default_duration' => $selection['default_duration'],
            'default_total' => $selection['default_total'],
        ];
    }

    /**
     * Replace the services attached to a booking, rebuilding the pivot rows.
     *
     * @param  Collection<int, Service>  $services
     */
    public function syncBookingServices(Booking $booking, Collection $services): void
    {
        $booking->services()->sync($this->servicePivot($services));
    }

    /**
     * @param  Collection<int, Service>  $services
     * @return array<int, array<string, float>>
     */
    private function servicePivot(Collection $services): array
    {
        $pivot = [];

        foreach ($services as $service) {
            $hours = (float) $service->default_duration_hours;
            $rate = (float) $service->price_per_hour;
            $pivot[$service->id] = [
                'duration_hours' => $hours,
                'price_per_hour' => $rate,
                'line_total' => round($rate * $hours, 2),
            ];
        }

        return $pivot;
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<int, int>
     */
    private function resolveCleanerIds(array $data): array
    {
        $ids = $data['cleaner_ids'] ?? (! empty($data['cleaner_id']) ? [$data['cleaner_id']] : []);

        return array_values(array_unique(array_filter(array_map('intval', (array) $ids))));
    }

    /**
     * The services on a booking, falling back to the primary service for
     * legacy rows created before multi-service support.
     *
     * @return Collection<int, Service>
     */
    private function bookingServices(Booking $booking): Collection
    {
        $services = $booking->relationLoaded('services') ? $booking->services : $booking->services()->get();

        if ($services->isEmpty()) {
            return $booking->service ? collect([$booking->service]) : collect();
        }

        return $services;
    }

    /**
     * Assign (or unassign with null) a cleaner, enforcing the eligibility rules.
     */
    public function assignCleaner(Booking $booking, ?int $cleanerId, User $actor, bool $validate = true): Booking
    {
        if ($cleanerId === null) {
            $previous = $booking->cleaner;
            $booking->cleaners()->sync([]);
            $booking->update(['cleaner_id' => null]);

            if ($previous) {
                $booking->setRelation('cleaner', $previous);
                $this->notifier->cleaner($booking, 'job_unassigned');
                $booking->setRelation('cleaner', null);
            }

            return $booking->fresh(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user']);
        }

        $cleaner = Cleaner::with(['user', 'services', 'workingHours', 'timeOff'])->findOrFail($cleanerId);

        if ($validate) {
            $verdict = $this->availability->evaluateForServices(
                $cleaner,
                $this->bookingServices($booking),
                $booking->scheduled_date,
                (string) $booking->start_time,
                (float) $booking->duration_hours,
                $booking->id,
            );

            if (! $verdict['eligible']) {
                throw ValidationException::withMessages([
                    'cleaner_id' => $verdict['reasons'],
                ]);
            }
        }

        $booking->cleaners()->sync([$cleaner->id]);
        $booking->update(['cleaner_id' => $cleaner->id]);
        $booking->load(['customer.user', 'service', 'cleaner.user']);
        $this->notifier->cleaner($booking, 'job_assigned');

        return $booking;
    }

    /**
     * Assign several cleaners to a booking at once, enforcing eligibility for
     * every selected cleaner against all of the booking's services. The primary
     * `cleaner_id` tracks the first cleaner for backwards compatibility.
     *
     * @param  array<int, int>  $cleanerIds
     */
    public function assignCleaners(Booking $booking, array $cleanerIds, User $actor, bool $validate = true): Booking
    {
        $cleanerIds = array_values(array_unique(array_filter(array_map('intval', $cleanerIds))));

        $previousIds = $booking->cleaners()->pluck('cleaners.id')->map(fn ($id) => (int) $id)->all();
        if ($previousIds === [] && $booking->cleaner_id !== null) {
            $previousIds = [(int) $booking->cleaner_id];
        }

        if ($validate && $cleanerIds !== []) {
            $services = $this->bookingServices($booking);

            foreach ($cleanerIds as $id) {
                $cleaner = Cleaner::with(['user', 'services', 'workingHours', 'timeOff'])->findOrFail($id);
                $verdict = $this->availability->evaluateForServices(
                    $cleaner, $services, $booking->scheduled_date, (string) $booking->start_time, (float) $booking->duration_hours, $booking->id,
                );

                if (! $verdict['eligible']) {
                    throw ValidationException::withMessages([
                        'cleaner_ids' => array_map(fn (string $reason) => trim(($cleaner->user?->name ? $cleaner->user->name.': ' : '').$reason), $verdict['reasons']),
                    ]);
                }
            }
        }

        $booking->cleaners()->sync($cleanerIds);
        $booking->update(['cleaner_id' => $cleanerIds[0] ?? null]);

        foreach (array_diff($cleanerIds, $previousIds) as $id) {
            $this->notifyAssignedCleaner($booking, (int) $id, 'job_assigned');
        }
        foreach (array_diff($previousIds, $cleanerIds) as $id) {
            $this->notifyAssignedCleaner($booking, (int) $id, 'job_unassigned');
        }

        return $booking->fresh(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user']);
    }

    /**
     * Send a job notification to a specific assigned cleaner by temporarily
     * pointing the booking's primary cleaner relation at them.
     */
    private function notifyAssignedCleaner(Booking $booking, int $cleanerId, string $event): void
    {
        $cleaner = Cleaner::with('user')->find($cleanerId);

        if ($cleaner === null) {
            return;
        }

        $booking->setRelation('cleaner', $cleaner);
        $this->notifier->cleaner($booking, $event);
    }

    /**
     * Move a booking through the status machine, writing history and side effects.
     */
    public function changeStatus(Booking $booking, BookingStatus $to, User $actor, ?string $note = null, ?string $cancellationReason = null, ?float $finalPrice = null): Booking
    {
        $from = $booking->status;

        if ($from === $to) {
            return $booking;
        }

        // Administrative staff may move a booking to any status at will — for
        // example to undo a mistaken cancellation or step a job back a stage.
        // The strict state machine still guards customer/cleaner self-service.
        if (! $actor->isAdministrative() && ! $from->canTransitionTo($to)) {
            throw ValidationException::withMessages([
                'status' => ["A booking cannot move from {$from->value} to {$to->value}."],
            ]);
        }

        if ($to === BookingStatus::Confirmed && $booking->cleaner_id === null) {
            throw ValidationException::withMessages([
                'status' => ['A cleaner must be assigned before confirming a booking.'],
            ]);
        }

        DB::transaction(function () use ($booking, $from, $to, $actor, $note, $cancellationReason, $finalPrice) {
            $attributes = ['status' => $to];

            if ($to === BookingStatus::InProgress) {
                $attributes['started_at'] = now();
            }

            if ($to === BookingStatus::Completed) {
                $attributes['completed_at'] = now();

                // A "price on completion" (TBD) job gets its final amount here.
                if ($finalPrice !== null) {
                    $attributes['total_price'] = round($finalPrice, 2);
                    $attributes['price_overridden'] = true;
                    $attributes['price_type'] = Booking::PRICE_FIXED;
                }
            }

            if ($to === BookingStatus::Cancelled) {
                $attributes['cancelled_at'] = now();
                $attributes['cancelled_by'] = $actor->id;
                $attributes['cancellation_reason'] = $cancellationReason;
            }

            // Moving backwards (e.g. undoing a cancel/complete) must not leave
            // stale lifecycle timestamps behind.
            if ($to !== BookingStatus::Cancelled) {
                $attributes['cancelled_at'] = null;
                $attributes['cancelled_by'] = null;
                $attributes['cancellation_reason'] = null;
            }
            if ($to !== BookingStatus::Completed) {
                $attributes['completed_at'] = null;
            }
            if (in_array($to, [BookingStatus::Pending, BookingStatus::Confirmed, BookingStatus::Cancelled], true)) {
                $attributes['started_at'] = null;
            }

            $booking->update($attributes);
            $this->recordHistory($booking, $from, $to, $actor, $note);
        });

        // Keep the cleaner's completed-jobs tally correct whether this booking
        // just entered or just left the completed state.
        if (($to === BookingStatus::Completed || $from === BookingStatus::Completed) && $booking->cleaner_id !== null) {
            $this->recalculateCompletedJobs((int) $booking->cleaner_id);
        }

        $booking->load(['customer.user', 'service', 'cleaner.user']);
        $this->dispatchStatusNotifications($booking, $to, $actor, $cancellationReason);

        // Confirming a pending booking is what releases the staff assignment
        // emails held back while it was pending — staff only hear about
        // confirmed work. This always runs, independent of the approval gate.
        if ($from === BookingStatus::Pending && $to === BookingStatus::Confirmed) {
            $this->releaseHeldStaffNotifications($booking);
        }

        return $booking;
    }

    /**
     * Notify every cleaner currently assigned to a just-approved booking that
     * they have the job. Used when confirmation releases assignment emails that
     * were held while the booking was still pending admin approval.
     */
    private function releaseHeldStaffNotifications(Booking $booking): void
    {
        $cleanerIds = $booking->cleaners()->pluck('cleaners.id')->map(fn ($id): int => (int) $id)->all();

        if ($cleanerIds === [] && $booking->cleaner_id !== null) {
            $cleanerIds = [(int) $booking->cleaner_id];
        }

        foreach ($cleanerIds as $id) {
            $this->notifyAssignedCleaner($booking, $id, 'job_assigned');
        }
    }

    private function recalculateCompletedJobs(int $cleanerId): void
    {
        $count = Booking::where('cleaner_id', $cleanerId)
            ->where('status', BookingStatus::Completed->value)
            ->count();

        Cleaner::whereKey($cleanerId)->update(['completed_jobs_count' => $count]);
    }

    /**
     * Reschedule a booking, re-validating cleaner availability.
     */
    public function reschedule(Booking $booking, string $date, string $startTime, ?float $duration, User $actor, bool $enforceCustomerRules, ?string $historyNote = null): Booking
    {
        $newDate = Carbon::parse($date);
        $startTime = $this->normalizeTime($startTime);
        $duration ??= (float) $booking->duration_hours;

        $services = $this->bookingServices($booking);
        $this->assertDurationWithinCombinedBounds(
            (float) $services->sum(fn (Service $s) => (float) $s->min_duration_hours),
            (float) $services->sum(fn (Service $s) => (float) $s->max_duration_hours),
            $duration,
        );
        $this->assertWithinBusinessHours($startTime, $duration);

        if ($enforceCustomerRules) {
            $this->assertCancellationWindow($booking, 'reschedule');
            $this->assertLeadTime($newDate, $startTime);
        }

        $unassigned = false;

        DB::transaction(function () use ($booking, $services, $newDate, $startTime, $duration, $actor, $historyNote, &$unassigned) {
            $booking->update([
                'scheduled_date' => $newDate->toDateString(),
                'start_time' => $startTime,
                'duration_hours' => $duration,
                'end_time' => $this->endTime($startTime, $duration),
                'total_price' => $booking->price_overridden
                    ? $booking->total_price
                    : round((float) $booking->price_per_hour * $duration, 2),
            ]);

            // Drop any assigned cleaner who is no longer free for the new slot.
            $assignedIds = $booking->cleaners()->pluck('cleaners.id')->map(fn ($id) => (int) $id)->all();
            if ($assignedIds === [] && $booking->cleaner_id !== null) {
                $assignedIds = [(int) $booking->cleaner_id];
            }

            if ($assignedIds !== []) {
                $stillEligible = [];
                foreach ($assignedIds as $id) {
                    $cleaner = Cleaner::with(['user', 'services', 'workingHours', 'timeOff'])->find($id);
                    if ($cleaner && $this->availability->evaluateForServices($cleaner, $services, $newDate, $startTime, $duration, $booking->id)['eligible']) {
                        $stillEligible[] = $id;
                    }
                }

                if (count($stillEligible) !== count($assignedIds)) {
                    $booking->cleaners()->sync($stillEligible);
                    $booking->update([
                        'cleaner_id' => $stillEligible[0] ?? null,
                        'status' => $stillEligible === [] ? BookingStatus::Pending : $booking->status,
                    ]);
                    $unassigned = true;
                }
            }

            $this->recordHistory($booking, $booking->status, $booking->status, $actor, $historyNote ?? 'Booking rescheduled.');
        });

        $booking->load(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user']);
        $this->notifier->customer($booking, 'booking_rescheduled');

        return $booking->fresh(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user']);
    }

    /**
     * Record a customer's reschedule request for admin approval. The booking's
     * current slot is left untouched until an admin approves the request.
     */
    public function requestReschedule(Booking $booking, string $date, string $startTime, ?float $duration, User $actor, ?string $reason = null): Booking
    {
        $newDate = Carbon::parse($date);
        $startTime = $this->normalizeTime($startTime);
        $duration ??= (float) $booking->duration_hours;

        // Validate the requested slot up front so the customer gets instant feedback.
        $services = $this->bookingServices($booking);
        $this->assertDurationWithinCombinedBounds(
            (float) $services->sum(fn (Service $s) => (float) $s->min_duration_hours),
            (float) $services->sum(fn (Service $s) => (float) $s->max_duration_hours),
            $duration,
        );
        $this->assertWithinBusinessHours($startTime, $duration);
        $this->assertCancellationWindow($booking, 'reschedule');
        $this->assertLeadTime($newDate, $startTime);

        $booking->update([
            'reschedule_status' => Booking::RESCHEDULE_PENDING,
            'reschedule_date' => $newDate->toDateString(),
            'reschedule_start_time' => $startTime,
            'reschedule_duration_hours' => $duration,
            'reschedule_reason' => $reason,
            'reschedule_requested_at' => now(),
        ]);

        $booking->load(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user']);
        $this->notifier->customer($booking, 'reschedule_requested');
        $this->notifier->admins($booking, 'admin_reschedule_requested', [
            'requested' => $newDate->toDateString().' '.$startTime,
        ]);

        return $booking->fresh(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user']);
    }

    /**
     * Approve a pending reschedule request, applying the requested slot.
     */
    public function approveReschedule(Booking $booking, User $actor, ?string $note = null): Booking
    {
        if ($booking->reschedule_status !== Booking::RESCHEDULE_PENDING) {
            throw ValidationException::withMessages([
                'reschedule' => ['There is no pending reschedule request on this booking.'],
            ]);
        }

        $date = $booking->reschedule_date->toDateString();
        $startTime = (string) $booking->reschedule_start_time;
        $duration = (float) $booking->reschedule_duration_hours;

        // Apply it as an admin reschedule (no customer cutoffs re-checked), then
        // clear the request. reschedule() already notifies the customer.
        $booking = $this->reschedule(
            $booking,
            $date,
            $startTime,
            $duration,
            $actor,
            enforceCustomerRules: false,
            historyNote: $note ? 'Reschedule approved — '.$note : 'Reschedule approved.',
        );
        $booking->update([
            'reschedule_status' => Booking::RESCHEDULE_NONE,
            'reschedule_date' => null,
            'reschedule_start_time' => null,
            'reschedule_duration_hours' => null,
            'reschedule_reason' => null,
            'reschedule_requested_at' => null,
        ]);

        return $booking->fresh(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user']);
    }

    /**
     * Decline a pending reschedule request; the booking keeps its current slot.
     */
    public function rejectReschedule(Booking $booking, User $actor, ?string $reason = null): Booking
    {
        if ($booking->reschedule_status !== Booking::RESCHEDULE_PENDING) {
            throw ValidationException::withMessages([
                'reschedule' => ['There is no pending reschedule request on this booking.'],
            ]);
        }

        $booking->update([
            'reschedule_status' => Booking::RESCHEDULE_REJECTED,
            'reschedule_date' => null,
            'reschedule_start_time' => null,
            'reschedule_duration_hours' => null,
            'reschedule_reason' => null,
            'reschedule_requested_at' => null,
        ]);

        $this->recordHistory($booking, $booking->status, $booking->status, $actor, $reason ? 'Reschedule declined — '.$reason : 'Reschedule declined.');

        $booking->load(['customer.user', 'service', 'cleaner.user']);
        $this->notifier->customer($booking, 'reschedule_rejected', [
            'reason' => $reason ? "Reason: $reason" : '',
        ]);

        return $booking;
    }

    public function cancel(Booking $booking, ?string $reason, User $actor, bool $enforceCustomerRules): Booking
    {
        if ($enforceCustomerRules) {
            if (! in_array($booking->status, [BookingStatus::Pending, BookingStatus::Confirmed], true)) {
                throw ValidationException::withMessages([
                    'status' => ['Only pending or confirmed bookings can be cancelled.'],
                ]);
            }
            $this->assertCancellationWindow($booking, 'cancel');
        }

        $booking = $this->changeStatus($booking, BookingStatus::Cancelled, $actor, $reason, $reason);

        if ($enforceCustomerRules) {
            $this->notifier->admins($booking, 'admin_booking_cancelled', ['reason' => $reason ? "Reason: $reason" : '']);
        }

        return $booking;
    }

    public function markPaid(Booking $booking, bool $paid): Booking
    {
        $booking->update([
            'is_paid' => $paid,
            'paid_at' => $paid ? now() : null,
        ]);

        return $booking;
    }

    public function generateReference(): string
    {
        do {
            $candidate = 'DTD-'.random_int(1000, 999999);
        } while (Booking::withTrashed()->where('reference', $candidate)->exists());

        return $candidate;
    }

    private function dispatchStatusNotifications(Booking $booking, BookingStatus $to, User $actor, ?string $reason): void
    {
        match ($to) {
            BookingStatus::Confirmed => $this->notifier->customer($booking, 'booking_confirmed'),
            BookingStatus::Completed => $this->notifier->customer($booking, 'booking_completed'),
            BookingStatus::Cancelled => $this->notifier->customer($booking, 'booking_cancelled', ['reason' => $reason ? "Reason: $reason" : '']),
            default => null,
        };
    }

    private function recordHistory(Booking $booking, ?BookingStatus $from, BookingStatus $to, User $actor, ?string $note): void
    {
        BookingStatusHistory::create([
            'booking_id' => $booking->id,
            'from_status' => $from?->value,
            'to_status' => $to->value,
            'changed_by' => $actor->id,
            'note' => $note,
        ]);
    }

    private function assertServiceBookable(Service $service, bool $enforceCustomerRules): void
    {
        if ($enforceCustomerRules && ! $service->is_live) {
            throw ValidationException::withMessages([
                'service_id' => ['This service is not currently available for booking.'],
            ]);
        }
    }

    /**
     * Validate the booking duration against the combined bounds of all selected
     * services (sum of each service's min/max).
     */
    private function assertDurationWithinCombinedBounds(float $min, float $max, float $duration): void
    {
        if ($duration < $min || ($max > 0 && $duration > $max)) {
            $minLabel = rtrim(rtrim(number_format($min, 1), '0'), '.');
            $maxLabel = rtrim(rtrim(number_format($max, 1), '0'), '.');
            throw ValidationException::withMessages([
                'duration_hours' => ["Duration must be between {$minLabel} and {$maxLabel} hours for the selected service(s)."],
            ]);
        }
    }

    private function assertWithinBusinessHours(string $startTime, float $duration): void
    {
        $open = $this->toMinutes($this->settings->string('business_open_time', '08:00'));
        $close = $this->toMinutes($this->settings->string('business_close_time', '20:00'));
        $start = $this->toMinutes($startTime);
        $end = $start + (int) round($duration * 60);

        if ($start < $open || $end > $close) {
            $openLabel = $this->settings->string('business_open_time', '08:00');
            $closeLabel = $this->settings->string('business_close_time', '20:00');
            throw ValidationException::withMessages([
                'start_time' => ["Bookings must start and finish within business hours ({$openLabel} to {$closeLabel})."],
            ]);
        }
    }

    private function assertLeadTime(CarbonInterface $date, string $startTime): void
    {
        $leadHours = $this->settings->int('booking_lead_time_hours', 24);
        $start = Carbon::parse($date->toDateString().' '.$startTime);

        if ($start->lt(now()->addHours($leadHours))) {
            throw ValidationException::withMessages([
                'scheduled_date' => ["Bookings must be made at least {$leadHours} hours in advance."],
            ]);
        }
    }

    private function assertCancellationWindow(Booking $booking, string $action): void
    {
        $cutoffHours = $this->settings->int('cancellation_cutoff_hours', 12);
        $start = Carbon::parse($booking->scheduled_date->toDateString().' '.$booking->start_time);

        if ($start->lt(now()->addHours($cutoffHours))) {
            $verb = $action === 'cancel' ? 'cancelled' : 'rescheduled';
            throw ValidationException::withMessages([
                'scheduled_date' => ["Bookings can only be {$verb} at least {$cutoffHours} hours before the start time."],
            ]);
        }
    }

    private function endTime(string $startTime, float $duration): string
    {
        $end = $this->toMinutes($startTime) + (int) round($duration * 60);

        return sprintf('%02d:%02d', intdiv($end, 60), $end % 60);
    }

    private function normalizeTime(string $time): string
    {
        [$h, $m] = array_pad(explode(':', $time), 2, '0');

        return sprintf('%02d:%02d', (int) $h, (int) $m);
    }

    private function toMinutes(string $time): int
    {
        [$h, $m] = array_pad(explode(':', $time), 2, '0');

        return ((int) $h * 60) + (int) $m;
    }
}
