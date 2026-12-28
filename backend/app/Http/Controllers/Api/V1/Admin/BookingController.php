<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\BookingSource;
use App\Enums\BookingStatus;
use App\Http\Concerns\ApiResponses;
use App\Http\Concerns\HandlesBulkDeletion;
use App\Http\Concerns\HandlesResourceQueries;
use App\Http\Controllers\Controller;
use App\Http\Requests\Admin\AssignCleanerRequest;
use App\Http\Requests\Admin\ChangeStatusRequest;
use App\Http\Requests\Admin\StoreBookingRequest;
use App\Http\Requests\Admin\UpdateBookingRequest;
use App\Http\Resources\BookingResource;
use App\Models\Address;
use App\Models\Booking;
use App\Models\Cleaner;
use App\Models\Service;
use App\Services\ActivityLogger;
use App\Services\BookingService;
use App\Services\CleanerAvailabilityService;
use Carbon\Carbon;
use Illuminate\Contracts\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

class BookingController extends Controller
{
    use ApiResponses, HandlesBulkDeletion, HandlesResourceQueries;

    public function __construct(
        private readonly BookingService $bookings,
        private readonly CleanerAvailabilityService $availability,
        private readonly ActivityLogger $activity,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $query = $this->filtered($request)->with(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user']);
        $this->applySort($query, $request, ['scheduled_date', 'created_at', 'total_price', 'status'], '-scheduled_date');

        return $this->paginated($query->paginate($this->perPage($request)), BookingResource::class);
    }

    public function store(StoreBookingRequest $request): JsonResponse
    {
        $booking = $this->bookings->create($request->validated(), $request->user(), BookingSource::Admin, enforceCustomerRules: false);
        $this->activity->log('booking.created', $booking, ['reference' => $booking->reference]);

        return $this->created(new BookingResource($booking), 'Booking created.');
    }

    public function duplicate(Request $request, Booking $booking): JsonResponse
    {
        $validated = $request->validate([
            'scheduled_date' => ['nullable', 'date'],
            'start_time' => ['nullable', 'date_format:H:i'],
            'copy_cleaners' => ['nullable', 'boolean'],
        ]);

        $copy = $this->bookings->duplicate(
            $booking,
            $request->user(),
            $validated['scheduled_date'] ?? null,
            $validated['start_time'] ?? null,
            $request->has('copy_cleaners') ? $request->boolean('copy_cleaners') : true,
        );

        $this->activity->log('booking.duplicated', $copy, ['source' => $booking->reference, 'reference' => $copy->reference]);

        return $this->created(new BookingResource($copy), 'Booking duplicated.');
    }

    public function show(Booking $booking): JsonResponse
    {
        $booking->load(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user', 'address', 'review', 'statusHistory.changedBy', 'photos.cleaner.user']);

        return $this->ok(new BookingResource($booking));
    }

    public function update(UpdateBookingRequest $request, Booking $booking): JsonResponse
    {
        $data = $request->validated();

        // Changing the booking's address must refresh the frozen snapshot that
        // the booking detail view renders from — otherwise the edit shows the
        // old address even though address_id changed.
        if (array_key_exists('address_id', $data)) {
            $address = $data['address_id'] !== null ? Address::find($data['address_id']) : null;
            $data['address_snapshot'] = $address?->toSnapshot();
        }

        if (isset($data['start_time'])) {
            $data['start_time'] = $this->normalizeTime($data['start_time']);
        }

        $duration = isset($data['duration_hours']) ? (float) $data['duration_hours'] : (float) $booking->duration_hours;
        $start = $data['start_time'] ?? (string) $booking->start_time;

        if (isset($data['start_time']) || isset($data['duration_hours'])) {
            $data['end_time'] = $this->endTime($start, $duration);
        }

        // Changing the service(s) re-points the primary service and recomputes the
        // blended hourly rate; the pivot is synced after the row is saved.
        $selection = null;
        if (! empty($data['service_ids']) || isset($data['service_id'])) {
            $selection = $this->bookings->resolveServicesForUpdate($data);
            $data['service_id'] = $selection['service_id'];
            $data['price_per_hour'] = $selection['price_per_hour'];
        }
        unset($data['service_ids']);

        $rate = isset($data['price_per_hour']) ? (float) $data['price_per_hour'] : (float) $booking->price_per_hour;

        $becomesWork = ($data['booking_type'] ?? null) === Booking::TYPE_WORK && $booking->booking_type === Booking::TYPE_QUOTE;
        $newPriceType = in_array($data['price_type'] ?? null, Booking::PRICE_TYPES, true) ? $data['price_type'] : null;

        if ($newPriceType === Booking::PRICE_TBD) {
            // Price-on-completion: clear any amount until the job is finished.
            $data['total_price'] = 0;
            $data['price_overridden'] = false;
        } elseif (array_key_exists('total_price', $data) && $data['total_price'] !== null) {
            $data['total_price'] = round((float) $data['total_price'], 2);
            $data['price_overridden'] = true;
        } elseif ($becomesWork) {
            // Converting a quote visit into the actual job: price it from its services.
            $data['total_price'] = $this->priceFromServices($booking, $duration);
            $data['price_overridden'] = false;
        } elseif (($data['booking_type'] ?? null) === Booking::TYPE_QUOTE) {
            $data['total_price'] = 0;
            $data['price_overridden'] = true;
        } elseif (! $booking->price_overridden && ($selection !== null || isset($data['duration_hours']))) {
            // Recompute from the (possibly new) services and duration, unless an
            // admin has fixed the price by hand.
            $data['total_price'] = ($selection !== null && abs($duration - $selection['default_duration']) < 0.001)
                ? $selection['default_total']
                : round($rate * $duration, 2);
        }

        $booking->update($data);

        if ($selection !== null) {
            $this->bookings->syncBookingServices($booking, $selection['services']);
        }

        $this->activity->log('booking.updated', $booking, $booking->getChanges());

        return $this->ok(new BookingResource($booking->load(['customer.user', 'service', 'services', 'cleaner.user', 'cleaners.user'])), 'Booking updated.');
    }

    public function changeStatus(ChangeStatusRequest $request, Booking $booking): JsonResponse
    {
        $booking = $this->bookings->changeStatus(
            $booking,
            BookingStatus::from($request->string('status')->toString()),
            $request->user(),
            $request->input('note'),
            $request->input('cancellation_reason'),
            $request->filled('total_price') ? (float) $request->input('total_price') : null,
        );

        $this->activity->log('booking.status_changed', $booking, ['status' => $booking->status->value]);

        return $this->ok(new BookingResource($booking), 'Booking status updated.');
    }

    public function assign(AssignCleanerRequest $request, Booking $booking): JsonResponse
    {
        $validate = ! $request->boolean('allow_unavailable');

        if ($request->has('cleaner_ids')) {
            $ids = array_map('intval', (array) $request->input('cleaner_ids', []));
            $booking = $this->bookings->assignCleaners($booking, $ids, $request->user(), $validate);
            $this->activity->log('booking.assigned', $booking, ['cleaner_ids' => $ids, 'override' => ! $validate]);

            $message = $ids === [] ? 'Cleaners unassigned.' : count($ids).' cleaner(s) assigned.';

            return $this->ok(new BookingResource($booking), $message);
        }

        $cleanerId = $request->input('cleaner_id') !== null ? (int) $request->input('cleaner_id') : null;
        $booking = $this->bookings->assignCleaner($booking, $cleanerId, $request->user(), $validate);
        $this->activity->log('booking.assigned', $booking, ['cleaner_id' => $cleanerId, 'override' => ! $validate]);

        return $this->ok(new BookingResource($booking), $cleanerId ? 'Cleaner assigned.' : 'Cleaner unassigned.');
    }

    public function approveReschedule(Booking $booking, Request $request): JsonResponse
    {
        $validated = $request->validate(['note' => ['nullable', 'string', 'max:255']]);
        $booking = $this->bookings->approveReschedule($booking, $request->user(), $validated['note'] ?? null);
        $this->activity->log('booking.reschedule_approved', $booking);

        return $this->ok(new BookingResource($booking), 'Reschedule approved.');
    }

    public function rejectReschedule(Booking $booking, Request $request): JsonResponse
    {
        $validated = $request->validate(['reason' => ['nullable', 'string', 'max:255']]);
        $booking = $this->bookings->rejectReschedule($booking, $request->user(), $validated['reason'] ?? null);
        $this->activity->log('booking.reschedule_rejected', $booking);

        return $this->ok(new BookingResource($booking->load(['customer.user', 'service', 'cleaner.user'])), 'Reschedule declined.');
    }

    public function paid(Request $request, Booking $booking): JsonResponse
    {
        $paid = $request->has('is_paid') ? $request->boolean('is_paid') : ! $booking->is_paid;
        $booking = $this->bookings->markPaid($booking, $paid);
        $this->activity->log('booking.paid', $booking, ['is_paid' => $paid]);

        return $this->ok(new BookingResource($booking->load(['customer.user', 'service', 'cleaner.user'])), $paid ? 'Marked as paid.' : 'Marked as unpaid.');
    }

    public function destroy(Booking $booking): JsonResponse
    {
        $booking->delete();
        $this->activity->log('booking.deleted', $booking);

        return $this->message('Booking deleted.');
    }

    public function bulkDestroy(Request $request): JsonResponse
    {
        $ids = $this->validateBulkIds($request, 'bookings');

        $result = $this->runBulkDelete(
            Booking::whereIn('id', $ids)->get(),
            function (Booking $booking): ?string {
                $booking->delete();

                return null;
            },
        );

        $this->activity->log('booking.bulk_deleted', null, $result);

        return $this->ok($result, "Deleted {$result['deleted']} booking(s).");
    }

    public function statusCounts(Request $request): JsonResponse
    {
        $counts = (clone $this->filtered($request))
            ->selectRaw('status, COUNT(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');

        return $this->ok([
            'pending' => (int) ($counts[BookingStatus::Pending->value] ?? 0),
            'confirmed' => (int) ($counts[BookingStatus::Confirmed->value] ?? 0),
            'in_progress' => (int) ($counts[BookingStatus::InProgress->value] ?? 0),
            'completed' => (int) ($counts[BookingStatus::Completed->value] ?? 0),
            'cancelled' => (int) ($counts[BookingStatus::Cancelled->value] ?? 0),
            'total' => (int) $counts->sum(),
        ]);
    }

    public function availableCleaners(Request $request): JsonResponse
    {
        if ($request->has('show_all')) {
            $request->merge(['show_all' => $request->boolean('show_all')]);
        }

        $validated = $request->validate([
            'service_id' => ['required_without:service_ids', 'nullable', 'integer', 'exists:services,id'],
            'service_ids' => ['required_without:service_id', 'array', 'min:1'],
            'service_ids.*' => ['integer', 'exists:services,id'],
            'date' => ['required', 'date'],
            'start_time' => ['required', 'date_format:H:i'],
            'duration' => ['required', 'numeric', 'min:0.5', 'max:24'],
            'exclude_booking_id' => ['nullable', 'integer'],
            'show_all' => ['nullable', 'boolean'],
        ]);

        $serviceIds = ! empty($validated['service_ids'])
            ? array_map('intval', $validated['service_ids'])
            : [(int) $validated['service_id']];
        $services = Service::whereIn('id', $serviceIds)->get();
        $date = Carbon::parse($validated['date']);
        $showAll = (bool) ($validated['show_all'] ?? false);
        $excludeId = $validated['exclude_booking_id'] ?? null;

        $pool = $showAll
            ? Cleaner::with(['user', 'services', 'workingHours', 'timeOff'])->get()
            : $this->availability->candidatePoolForServices($services);

        $result = $pool->map(function ($cleaner) use ($services, $date, $validated, $excludeId) {
            $verdict = $this->availability->evaluateForServices($cleaner, $services, $date, $validated['start_time'], (float) $validated['duration'], $excludeId);

            return [
                'id' => $cleaner->id,
                'name' => $cleaner->user?->name,
                'avatar_url' => $cleaner->user?->avatar_path ? asset('storage/'.$cleaner->user->avatar_path) : null,
                'rating_avg' => (float) $cleaner->rating_avg,
                'eligible' => $verdict['eligible'],
                'reasons' => $verdict['reasons'],
            ];
        });

        if (! $showAll) {
            $result = $result->where('eligible', true)->values();
        }

        return $this->ok($result);
    }

    public function export(Request $request): StreamedResponse
    {
        $bookings = $this->filtered($request)->with(['customer.user', 'service', 'cleaner.user'])->orderByDesc('scheduled_date')->get();

        $filename = 'bookings-'.now()->format('Y-m-d').'.csv';

        return response()->streamDownload(function () use ($bookings) {
            $handle = fopen('php://output', 'w');
            fputcsv($handle, ['Reference', 'Date', 'Start', 'Duration (h)', 'Service', 'Customer', 'Cleaner', 'Status', 'Total', 'Paid']);

            foreach ($bookings as $b) {
                fputcsv($handle, [
                    $b->reference,
                    $b->scheduled_date->toDateString(),
                    substr((string) $b->start_time, 0, 5),
                    (float) $b->duration_hours,
                    $b->service?->name,
                    $b->customer?->user?->name,
                    $b->cleaner?->user?->name ?? 'Unassigned',
                    $b->status->value,
                    (float) $b->total_price,
                    $b->is_paid ? 'Yes' : 'No',
                ]);
            }

            fclose($handle);
        }, $filename, ['Content-Type' => 'text/csv']);
    }

    private function filtered(Request $request): Builder
    {
        return Booking::query()
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('booking_type'), fn ($q) => $q->where('booking_type', $request->string('booking_type')))
            ->when($request->filled('reschedule_status'), fn ($q) => $q->where('reschedule_status', $request->string('reschedule_status')))
            ->when($request->filled('service_id'), fn ($q) => $q->where('service_id', $request->integer('service_id')))
            ->when($request->filled('cleaner_id'), fn ($q) => $q->where('cleaner_id', $request->integer('cleaner_id')))
            ->when($request->filled('customer_id'), fn ($q) => $q->where('customer_id', $request->integer('customer_id')))
            ->when($request->filled('date_from'), fn ($q) => $q->whereDate('scheduled_date', '>=', $request->string('date_from')))
            ->when($request->filled('date_to'), fn ($q) => $q->whereDate('scheduled_date', '<=', $request->string('date_to')))
            ->when($request->boolean('unassigned'), fn ($q) => $q->whereNull('cleaner_id'))
            ->when($request->filled('is_paid'), fn ($q) => $q->where('is_paid', $request->boolean('is_paid')))
            ->when($request->filled('search'), function ($q) use ($request) {
                $term = '%'.$request->string('search').'%';
                $q->where(fn ($w) => $w->where('reference', 'like', $term)
                    ->orWhereHas('customer.user', fn ($u) => $u->where('name', 'like', $term)));
            });
    }

    /**
     * Price a booking from its attached services' rates for the given duration.
     */
    private function priceFromServices(Booking $booking, float $duration): float
    {
        $services = $booking->services()->get();
        $hours = (float) $services->sum(fn ($s) => (float) $s->pivot->duration_hours);
        $lineTotal = (float) $services->sum(fn ($s) => (float) $s->pivot->line_total);

        if ($hours <= 0) {
            return round((float) $booking->price_per_hour * $duration, 2);
        }
        if (abs($hours - $duration) < 0.001) {
            return round($lineTotal, 2);
        }

        return round(($lineTotal / $hours) * $duration, 2);
    }

    private function normalizeTime(string $time): string
    {
        [$h, $m] = array_pad(explode(':', $time), 2, '0');

        return sprintf('%02d:%02d', (int) $h, (int) $m);
    }

    private function endTime(string $startTime, float $duration): string
    {
        [$h, $m] = array_pad(explode(':', $startTime), 2, '0');
        $end = ((int) $h * 60) + (int) $m + (int) round($duration * 60);

        return sprintf('%02d:%02d', intdiv($end, 60), $end % 60);
    }
}
