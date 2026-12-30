<?php

namespace App\Http\Controllers\Api\V1\Cleaner;

use App\Http\Concerns\ApiResponses;
use App\Http\Controllers\Controller;
use App\Models\Cleaner;
use App\Models\CleanerAttendance;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Employee attendance: one shift per cleaner per day. Clock in starts the
 * day's shift, clock out ends it. Independent of per-job time logs.
 */
class AttendanceController extends Controller
{
    use ApiResponses;

    public function today(Request $request): JsonResponse
    {
        $cleaner = $this->cleaner($request);

        return $this->ok($this->payload($this->todayRow($cleaner)));
    }

    public function clockIn(Request $request): JsonResponse
    {
        $cleaner = $this->cleaner($request);
        $row = $this->todayRow($cleaner);

        if ($row !== null && $row->clock_out_at !== null) {
            throw ValidationException::withMessages([
                'attendance' => ['You have already clocked out for today.'],
            ]);
        }

        if ($row === null) {
            $row = CleanerAttendance::create([
                'cleaner_id' => $cleaner->id,
                'work_date' => today()->toDateString(),
                'clock_in_at' => now(),
            ]);
        }

        return $this->ok($this->payload($row), 'Clocked in for today.');
    }

    public function clockOut(Request $request): JsonResponse
    {
        $cleaner = $this->cleaner($request);
        $row = $this->todayRow($cleaner);

        if ($row === null) {
            throw ValidationException::withMessages([
                'attendance' => ['Clock in before clocking out.'],
            ]);
        }

        if ($row->clock_out_at !== null) {
            throw ValidationException::withMessages([
                'attendance' => ['You have already clocked out for today.'],
            ]);
        }

        $row->update(['clock_out_at' => now()]);

        return $this->ok($this->payload($row), 'Clocked out. Have a good evening!');
    }

    private function todayRow(Cleaner $cleaner): ?CleanerAttendance
    {
        return CleanerAttendance::where('cleaner_id', $cleaner->id)
            ->whereDate('work_date', today())
            ->first();
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(?CleanerAttendance $row): array
    {
        if ($row === null) {
            return ['status' => 'out', 'clock_in_at' => null, 'clock_out_at' => null, 'worked_minutes' => 0];
        }

        $end = $row->clock_out_at ?? now();

        return [
            'status' => $row->clock_out_at === null ? 'in' : 'done',
            'clock_in_at' => $row->clock_in_at?->toIso8601String(),
            'clock_out_at' => $row->clock_out_at?->toIso8601String(),
            'worked_minutes' => $row->clock_in_at ? $row->clock_in_at->diffInMinutes($end) : 0,
        ];
    }

    private function cleaner(Request $request): Cleaner
    {
        $cleaner = $request->user()->cleaner;
        abort_if($cleaner === null, 403, 'No cleaner profile found for this account.');

        return $cleaner;
    }
}
