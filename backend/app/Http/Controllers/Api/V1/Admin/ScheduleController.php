<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Concerns\ApiResponses;
use App\Http\Controllers\Controller;
use App\Http\Resources\BookingResource;
use App\Http\Resources\CalendarEventResource;
use App\Models\Booking;
use App\Models\CalendarEvent;
use App\Models\CalendarFeed;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;

class ScheduleController extends Controller
{
    use ApiResponses;

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from' => ['required', 'date'],
            'to' => ['required', 'date', 'after_or_equal:from'],
            'cleaner_id' => ['nullable', 'integer', 'exists:cleaners,id'],
        ]);

        $from = Carbon::parse($validated['from'])->startOfDay();
        $to = Carbon::parse($validated['to'])->endOfDay();

        $bookings = Booking::query()
            ->with(['service', 'customer.user', 'cleaner.user'])
            ->whereBetween('scheduled_date', [$from->toDateString(), $to->toDateString()])
            ->when($request->filled('cleaner_id'), fn ($q) => $q->where('cleaner_id', $request->integer('cleaner_id')))
            ->orderBy('scheduled_date')
            ->orderBy('start_time')
            ->get();

        $bookingsByDate = $bookings
            ->groupBy(fn (Booking $b) => $b->scheduled_date->toDateString())
            ->map(fn ($group) => BookingResource::collection($group)->resolve());

        // External calendar events (Airbnb / third-party iCal feeds) are overlaid as
        // read-only markers. A cleaner filter hides them, since they are not assigned.
        $eventsByDate = $request->filled('cleaner_id')
            ? collect()
            : $this->eventsByDate($from, $to);

        $dates = $bookingsByDate->keys()
            ->merge($eventsByDate->keys())
            ->unique()
            ->sort()
            ->values();

        $payload = $dates->map(fn (string $date) => [
            'date' => $date,
            'bookings' => $bookingsByDate->get($date, []),
            'events' => $eventsByDate->get($date, []),
        ]);

        return $this->ok($payload);
    }

    /**
     * Multi-calendar (property timeline): every active feed as a row, with the
     * reservations that overlap the requested range, so the admin can see all
     * listings side by side like a channel manager.
     */
    public function calendars(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from' => ['required', 'date'],
            'to' => ['required', 'date', 'after_or_equal:from'],
        ]);

        $from = Carbon::parse($validated['from'])->startOfDay();
        $to = Carbon::parse($validated['to'])->endOfDay();

        $feeds = CalendarFeed::query()
            ->where('is_active', true)
            ->with(['customer.user', 'events' => function ($q) use ($from, $to) {
                $q->whereDate('starts_on', '<=', $to->toDateString())
                    ->where(function ($inner) use ($from) {
                        $inner->whereNull('ends_on')->orWhereDate('ends_on', '>=', $from->toDateString());
                    })
                    ->orderBy('starts_on');
            }])
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get();

        $payload = $feeds->map(fn (CalendarFeed $feed) => [
            'id' => $feed->id,
            'name' => $feed->name,
            'location' => $feed->location,
            'source' => $feed->source,
            'customer_id' => $feed->customer_id,
            'customer_name' => $feed->customer?->user?->name,
            'events' => $feed->events->map(function (CalendarEvent $event) {
                $start = $event->starts_on;
                $end = $event->ends_on ?? $event->starts_on;

                return [
                    'id' => $event->id,
                    'uid' => $event->uid,
                    'summary' => $event->summary,
                    'location' => $event->location,
                    'status' => $event->status,
                    'notes' => $event->notes,
                    'starts_on' => $start?->toDateString(),
                    'ends_on' => $event->ends_on?->toDateString(),
                    'nights' => $start && $end ? max(0, $start->diffInDays($end)) : null,
                ];
            })->values(),
        ]);

        return $this->ok($payload);
    }

    /**
     * Expand overlapping calendar events across each day they cover within the range.
     *
     * @return Collection<string, array<int, array<string, mixed>>>
     */
    private function eventsByDate(Carbon $from, Carbon $to): Collection
    {
        $events = CalendarEvent::query()
            ->with('feed')
            ->whereHas('feed', fn ($q) => $q->where('is_active', true))
            ->whereDate('starts_on', '<=', $to->toDateString())
            ->where(function ($q) use ($from) {
                $q->whereNull('ends_on')->orWhereDate('ends_on', '>=', $from->toDateString());
            })
            ->orderBy('starts_on')
            ->get();

        $byDate = collect();

        foreach ($events as $event) {
            $start = $event->starts_on->copy()->max($from);
            $end = ($event->ends_on ?? $event->starts_on)->copy()->min($to);

            $base = (new CalendarEventResource($event))->resolve();

            for ($day = $start->copy(); $day->lte($end); $day->addDay()) {
                $key = $day->toDateString();
                $entry = $base + [
                    'is_checkin' => $day->isSameDay($event->starts_on),
                    'is_checkout' => $event->ends_on !== null && $day->isSameDay($event->ends_on),
                ];

                $byDate->put($key, array_merge($byDate->get($key, []), [$entry]));
            }
        }

        return $byDate;
    }
}
