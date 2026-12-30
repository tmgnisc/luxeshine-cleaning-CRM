<?php

namespace App\Http\Controllers\Api\V1\Cleaner;

use App\Enums\BookingStatus;
use App\Http\Concerns\ApiResponses;
use App\Http\Controllers\Controller;
use App\Http\Resources\BookingResource;
use App\Models\Booking;
use App\Models\Cleaner;
use App\Models\CleanerAttendance;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    use ApiResponses;

    public function index(Request $request): JsonResponse
    {
        $cleaner = $this->cleaner($request);

        $todayJobs = Booking::query()->forCleaner($cleaner->id)
            ->with(['service', 'customer.user', 'address'])
            ->whereDate('scheduled_date', today())
            ->whereIn('status', [BookingStatus::Confirmed->value, BookingStatus::InProgress->value, BookingStatus::Completed->value])
            ->orderBy('start_time')
            ->get();

        $tomorrowJobs = Booking::query()->forCleaner($cleaner->id)
            ->with(['service', 'customer.user', 'address'])
            ->whereDate('scheduled_date', today()->addDay())
            ->whereIn('status', [BookingStatus::Confirmed->value, BookingStatus::InProgress->value, BookingStatus::Completed->value])
            ->orderBy('start_time')
            ->get();

        $upcomingCount = Booking::query()->forCleaner($cleaner->id)
            ->whereDate('scheduled_date', '>', today())
            ->whereIn('status', [BookingStatus::Pending->value, BookingStatus::Confirmed->value])
            ->count();

        return $this->ok([
            'is_available' => $cleaner->is_available,
            'rating_avg' => (float) $cleaner->rating_avg,
            'rating_count' => $cleaner->rating_count,
            'completed_jobs_count' => $cleaner->completed_jobs_count,
            'today_jobs_count' => $todayJobs->count(),
            'tomorrow_jobs_count' => $tomorrowJobs->count(),
            'upcoming_count' => $upcomingCount,
            'today_jobs' => BookingResource::collection($todayJobs)->resolve(),
            'tomorrow_jobs' => BookingResource::collection($tomorrowJobs)->resolve(),
            'attendance' => $this->attendanceToday($cleaner),
        ]);
    }

    /**
     * Today's attendance shift for the dashboard clock-in/out widget.
     *
     * @return array<string, mixed>
     */
    private function attendanceToday(Cleaner $cleaner): array
    {
        $row = CleanerAttendance::where('cleaner_id', $cleaner->id)
            ->whereDate('work_date', today())
            ->first();

        if ($row === null) {
            return ['status' => 'out', 'clock_in_at' => null, 'clock_out_at' => null];
        }

        return [
            'status' => $row->clock_out_at === null ? 'in' : 'done',
            'clock_in_at' => $row->clock_in_at?->toIso8601String(),
            'clock_out_at' => $row->clock_out_at?->toIso8601String(),
        ];
    }

    private function cleaner(Request $request): Cleaner
    {
        $cleaner = $request->user()->cleaner;
        abort_if($cleaner === null, 403, 'No cleaner profile found for this account.');

        return $cleaner;
    }
}
