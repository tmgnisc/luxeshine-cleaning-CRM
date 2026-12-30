<?php

namespace App\Http\Controllers\Api\V1\Cleaner;

use App\Enums\BookingStatus;
use App\Enums\JobPhotoType;
use App\Http\Concerns\ApiResponses;
use App\Http\Concerns\HandlesResourceQueries;
use App\Http\Controllers\Controller;
use App\Http\Requests\Cleaner\StoreJobPhotoRequest;
use App\Http\Resources\BookingResource;
use App\Http\Resources\JobPhotoResource;
use App\Models\Booking;
use App\Models\Cleaner;
use App\Models\JobPhoto;
use App\Services\BookingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

class JobController extends Controller
{
    use ApiResponses, HandlesResourceQueries;

    public function __construct(private readonly BookingService $bookings) {}

    public function index(Request $request): JsonResponse
    {
        $cleaner = $this->cleaner($request);

        $query = Booking::query()
            ->forCleaner($cleaner->id)
            ->with(['service', 'customer.user', 'address'])
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('date_from'), fn ($q) => $q->whereDate('scheduled_date', '>=', $request->string('date_from')))
            ->when($request->filled('date_to'), fn ($q) => $q->whereDate('scheduled_date', '<=', $request->string('date_to')));

        $this->applySort($query, $request, ['scheduled_date', 'start_time'], 'scheduled_date');

        return $this->paginated($query->paginate($this->perPage($request)), BookingResource::class);
    }

    public function show(Request $request, Booking $booking): JsonResponse
    {
        $this->ensureOwns($request, $booking);
        $booking->load(['service', 'customer.user', 'address', 'photos.cleaner.user']);

        return $this->ok(new BookingResource($booking));
    }

    public function start(Request $request, Booking $booking): JsonResponse
    {
        $this->ensureOwns($request, $booking);

        if ($booking->photos_required && ! $booking->hasPhotoOfType(JobPhotoType::Before)) {
            throw ValidationException::withMessages([
                'photos' => ['Add at least one "before" photo before checking in.'],
            ]);
        }

        $booking = $this->bookings->changeStatus($booking, BookingStatus::InProgress, $request->user(), 'Checked in by cleaner.');

        return $this->ok(new BookingResource($booking->load(['service', 'customer.user', 'photos.cleaner.user'])), 'Checked in. Job started.');
    }

    public function complete(Request $request, Booking $booking): JsonResponse
    {
        $this->ensureOwns($request, $booking);

        if ($booking->photos_required && ! $booking->hasPhotoOfType(JobPhotoType::After)) {
            throw ValidationException::withMessages([
                'photos' => ['Add at least one "after" photo before checking out.'],
            ]);
        }

        $booking = $this->bookings->changeStatus($booking, BookingStatus::Completed, $request->user(), 'Checked out by cleaner.');

        return $this->ok(new BookingResource($booking->load(['service', 'customer.user', 'photos.cleaner.user'])), 'Checked out. Job completed.');
    }

    /**
     * Manual "Clock in" — stamps when the cleaner actually began work on this
     * job. Purely a time log: it records `work_started_at` and never touches
     * the booking status or the photo workflow. Only available once the booking
     * has been approved (confirmed) by the office.
     */
    public function clockIn(Request $request, Booking $booking): JsonResponse
    {
        $this->ensureOwns($request, $booking);
        $this->assertApprovedForTimeLog($booking);

        $booking->update([
            'work_started_at' => now(),
            // Starting a fresh log clears any previous clock-out time.
            'work_ended_at' => null,
        ]);

        return $this->ok(new BookingResource($booking->load(['service', 'customer.user', 'photos.cleaner.user'])), 'Clocked in.');
    }

    /**
     * Manual "Clock out" — stamps `work_ended_at`. Requires an open clock-in.
     */
    public function clockOut(Request $request, Booking $booking): JsonResponse
    {
        $this->ensureOwns($request, $booking);

        if ($booking->work_started_at === null) {
            throw ValidationException::withMessages([
                'work_log' => ['Clock in before clocking out of this job.'],
            ]);
        }

        $booking->update(['work_ended_at' => now()]);

        return $this->ok(new BookingResource($booking->load(['service', 'customer.user', 'photos.cleaner.user'])), 'Clocked out.');
    }

    /**
     * The manual job time log is only available after the office has approved
     * (confirmed) the booking, so a still-pending job can't be clocked.
     */
    private function assertApprovedForTimeLog(Booking $booking): void
    {
        if (in_array($booking->status, [BookingStatus::Pending, BookingStatus::Cancelled], true)) {
            throw ValidationException::withMessages([
                'work_log' => ['This job must be confirmed by the office before you can clock in.'],
            ]);
        }
    }

    public function uploadPhotos(StoreJobPhotoRequest $request, Booking $booking): JsonResponse
    {
        $this->ensureOwns($request, $booking);

        if ($booking->status->isFinal()) {
            throw ValidationException::withMessages([
                'photos' => ['Photos cannot be added to a completed or cancelled job.'],
            ]);
        }

        $cleaner = $request->user()->cleaner;
        $type = JobPhotoType::from($request->string('type')->value());

        foreach ($request->file('photos') as $file) {
            $path = $file->store("job-photos/{$booking->id}", 'public');

            $booking->photos()->create([
                'cleaner_id' => $cleaner?->id,
                'type' => $type,
                'disk' => 'public',
                'path' => $path,
                'original_name' => $file->getClientOriginalName(),
                'size' => $file->getSize(),
            ]);
        }

        $photos = $booking->photos()->where('type', $type->value)->with('cleaner.user')->get();

        return $this->ok(JobPhotoResource::collection($photos), 'Photos uploaded.');
    }

    public function destroyPhoto(Request $request, Booking $booking, JobPhoto $photo): JsonResponse
    {
        $this->ensureOwns($request, $booking);
        abort_unless($photo->booking_id === $booking->id, 404, 'Resource not found.');

        if ($booking->status->isFinal()) {
            throw ValidationException::withMessages([
                'photos' => ['Photos cannot be removed from a completed or cancelled job.'],
            ]);
        }

        Storage::disk($photo->disk)->delete($photo->path);
        $photo->delete();

        return $this->ok(null, 'Photo removed.');
    }

    private function cleaner(Request $request): Cleaner
    {
        $cleaner = $request->user()->cleaner;
        abort_if($cleaner === null, 403, 'No cleaner profile found for this account.');

        return $cleaner;
    }

    private function ensureOwns(Request $request, Booking $booking): void
    {
        $cleaner = $request->user()->cleaner;
        abort_unless($cleaner !== null && $booking->isAssignedTo($cleaner->id), 404, 'Resource not found.');
    }
}
