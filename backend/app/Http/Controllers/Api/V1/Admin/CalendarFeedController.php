<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\BookingSource;
use App\Http\Concerns\ApiResponses;
use App\Http\Controllers\Controller;
use App\Http\Resources\BookingResource;
use App\Http\Resources\CalendarFeedResource;
use App\Models\CalendarEvent;
use App\Models\CalendarFeed;
use App\Services\ActivityLogger;
use App\Services\BookingService;
use App\Services\IcalSyncService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class CalendarFeedController extends Controller
{
    use ApiResponses;

    public function __construct(
        private readonly IcalSyncService $sync,
        private readonly ActivityLogger $activity,
    ) {}

    public function index(): JsonResponse
    {
        $feeds = CalendarFeed::query()->with('customer.user')->orderBy('name')->get();

        return $this->ok(CalendarFeedResource::collection($feeds)->resolve());
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validateFeed($request);

        $feed = CalendarFeed::create($data);
        $feed->refresh();
        $this->activity->log('calendar_feed.created', $feed, $feed->only(['name', 'source']));

        // Pull events immediately so the admin sees results without waiting for the scheduler.
        if ($feed->is_active) {
            $this->sync->syncFeed($feed);
            $feed->refresh();
        }

        return $this->created(new CalendarFeedResource($feed), 'Calendar feed added.');
    }

    public function update(Request $request, CalendarFeed $calendarFeed): JsonResponse
    {
        $data = $this->validateFeed($request, $calendarFeed);

        $calendarFeed->update($data);
        $this->activity->log('calendar_feed.updated', $calendarFeed, $calendarFeed->getChanges());

        return $this->ok(new CalendarFeedResource($calendarFeed), 'Calendar feed updated.');
    }

    public function destroy(CalendarFeed $calendarFeed): JsonResponse
    {
        $calendarFeed->delete();
        $this->activity->log('calendar_feed.deleted', $calendarFeed);

        return $this->message('Calendar feed removed.');
    }

    public function sync(CalendarFeed $calendarFeed): JsonResponse
    {
        $result = $this->sync->syncFeed($calendarFeed);
        $this->activity->log('calendar_feed.synced', $calendarFeed, $result);
        $calendarFeed->refresh();

        $status = $result['status'] === 'success' ? 200 : 422;

        return $this->ok(new CalendarFeedResource($calendarFeed), $result['message'], $status);
    }

    public function syncAll(): JsonResponse
    {
        $result = $this->sync->syncAll();
        $this->activity->log('calendar_feed.synced_all', null, $result);

        return $this->ok(
            CalendarFeedResource::collection(CalendarFeed::orderBy('name')->get())->resolve(),
            "Synced {$result['feeds']} feed(s); imported {$result['imported']} reservation(s).",
        );
    }

    /** Save admin notes on a single stay (kept across feed syncs). */
    public function updateEventNotes(Request $request, CalendarEvent $calendarEvent): JsonResponse
    {
        $data = $request->validate(['notes' => ['nullable', 'string', 'max:2000']]);
        $calendarEvent->update(['notes' => $data['notes'] ?? null]);
        $this->activity->log('calendar_event.notes_updated', $calendarEvent);

        return $this->ok(['id' => $calendarEvent->id, 'notes' => $calendarEvent->notes], 'Notes saved.');
    }

    /**
     * Turn an Airbnb/iCal stay into a real cleaning job. Calendar events only
     * carry dates, so the office supplies the service(s), time and (optionally)
     * cleaner(s); the customer defaults to the feed's linked customer.
     */
    public function convertEventToJob(Request $request, CalendarEvent $calendarEvent, BookingService $bookings): JsonResponse
    {
        if ($calendarEvent->converted_booking_id !== null) {
            return $this->message('This stay has already been converted into a job.', 422);
        }

        $calendarEvent->loadMissing('feed');

        $data = $request->validate([
            'customer_id' => ['required', 'integer', Rule::exists('customers', 'id')],
            'service_ids' => ['required', 'array', 'min:1'],
            'service_ids.*' => ['integer', Rule::exists('services', 'id')],
            'address_id' => ['nullable', 'integer', Rule::exists('addresses', 'id')],
            'scheduled_date' => ['required', 'date'],
            'start_time' => ['required', 'date_format:H:i'],
            'duration_hours' => ['required', 'numeric', 'min:0.5', 'max:24'],
            'price_type' => ['sometimes', Rule::in(['hourly', 'fixed', 'estimate', 'tbd'])],
            'total_price' => ['nullable', 'numeric', 'min:0'],
            'cleaner_ids' => ['nullable', 'array'],
            'cleaner_ids.*' => ['integer', Rule::exists('cleaners', 'id')],
            'allow_unavailable' => ['sometimes', 'boolean'],
            'internal_notes' => ['nullable', 'string', 'max:2000'],
        ]);

        // Carry the stay's own notes through to the job when the office didn't add any.
        $data['internal_notes'] ??= trim(($calendarEvent->summary ? $calendarEvent->summary.' — ' : '').($calendarEvent->notes ?? '')) ?: null;

        $booking = $bookings->create($data, $request->user(), BookingSource::Admin, enforceCustomerRules: false);

        $calendarEvent->update(['converted_booking_id' => $booking->id]);
        $this->activity->log('calendar_event.converted', $calendarEvent, ['booking_id' => $booking->id, 'reference' => $booking->reference]);

        return $this->created(new BookingResource($booking), 'Stay converted into a job.');
    }

    /**
     * @return array<string, mixed>
     */
    private function validateFeed(Request $request, ?CalendarFeed $feed = null): array
    {
        return $request->validate([
            'name' => [$feed ? 'sometimes' : 'required', 'string', 'max:120'],
            'source' => ['sometimes', Rule::in(['airbnb', 'booking_com', 'vrbo', 'google', 'ical', 'other'])],
            'location' => ['sometimes', 'nullable', 'string', 'max:255'],
            'customer_id' => ['sometimes', 'nullable', 'integer', 'exists:customers,id'],
            'url' => [$feed ? 'sometimes' : 'required', 'url', 'max:2048'],
            'is_active' => ['sometimes', 'boolean'],
        ]);
    }
}
