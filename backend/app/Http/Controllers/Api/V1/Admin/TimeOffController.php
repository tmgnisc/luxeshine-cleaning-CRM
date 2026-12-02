<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Concerns\ApiResponses;
use App\Http\Concerns\HandlesResourceQueries;
use App\Http\Controllers\Controller;
use App\Http\Resources\CleanerTimeOffResource;
use App\Models\CleanerTimeOff;
use App\Notifications\TimeOffNotification;
use App\Services\ActivityLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class TimeOffController extends Controller
{
    use ApiResponses, HandlesResourceQueries;

    public function __construct(private readonly ActivityLogger $activity) {}

    public function index(Request $request): JsonResponse
    {
        $query = CleanerTimeOff::query()
            ->with('cleaner.user')
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->when($request->filled('cleaner_id'), fn ($q) => $q->where('cleaner_id', $request->integer('cleaner_id')))
            ->orderByRaw("FIELD(status, 'pending') DESC")
            ->orderByDesc('start_date');

        return $this->paginated($query->paginate($this->perPage($request)), CleanerTimeOffResource::class);
    }

    public function approve(Request $request, CleanerTimeOff $timeOff): JsonResponse
    {
        return $this->resolve($request, $timeOff, CleanerTimeOff::STATUS_APPROVED, 'timeoff_approved', 'Time off approved.');
    }

    public function reject(Request $request, CleanerTimeOff $timeOff): JsonResponse
    {
        return $this->resolve($request, $timeOff, CleanerTimeOff::STATUS_REJECTED, 'timeoff_rejected', 'Time off declined.');
    }

    public function cancel(Request $request, CleanerTimeOff $timeOff): JsonResponse
    {
        return $this->resolve($request, $timeOff, CleanerTimeOff::STATUS_CANCELLED, 'timeoff_cancelled', 'Time off cancelled.');
    }

    private function resolve(Request $request, CleanerTimeOff $timeOff, string $status, string $event, string $message): JsonResponse
    {
        $timeOff->update([
            'status' => $status,
            'reviewed_by' => $request->user()->id,
            'reviewed_at' => now(),
        ]);

        $timeOff->load('cleaner.user');
        $timeOff->cleaner?->user?->notify(new TimeOffNotification($timeOff, $event));
        $this->activity->log('time_off.'.$status, $timeOff->cleaner, ['time_off_id' => $timeOff->id]);

        return $this->ok(new CleanerTimeOffResource($timeOff), $message);
    }
}
