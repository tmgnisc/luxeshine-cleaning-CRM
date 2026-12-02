<?php

namespace App\Http\Controllers\Api\V1\Cleaner;

use App\Enums\UserRole;
use App\Http\Concerns\ApiResponses;
use App\Http\Controllers\Controller;
use App\Http\Requests\Cleaner\StoreTimeOffRequest;
use App\Http\Resources\CleanerTimeOffResource;
use App\Models\Cleaner;
use App\Models\CleanerTimeOff;
use App\Models\User;
use App\Notifications\TimeOffNotification;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Notification;

class TimeOffController extends Controller
{
    use ApiResponses;

    public function index(Request $request): JsonResponse
    {
        $cleaner = $this->cleaner($request);

        return $this->ok(CleanerTimeOffResource::collection(
            $cleaner->timeOff()->orderByDesc('start_date')->get(),
        ));
    }

    public function store(StoreTimeOffRequest $request): JsonResponse
    {
        $cleaner = $this->cleaner($request);
        $timeOff = $cleaner->timeOff()->create([
            ...$request->validated(),
            'status' => CleanerTimeOff::STATUS_PENDING,
        ]);

        $timeOff->setRelation('cleaner', $cleaner->loadMissing('user'));
        $this->notifyAdmins($timeOff);

        return $this->created(new CleanerTimeOffResource($timeOff), 'Time off requested. It is awaiting admin approval.');
    }

    public function destroy(Request $request, CleanerTimeOff $timeOff): JsonResponse
    {
        $cleaner = $this->cleaner($request);

        abort_unless($timeOff->cleaner_id === $cleaner->id, 403, 'This action is unauthorized.');

        // Approved time off can only be removed by an admin; cleaners may withdraw
        // their own pending or already-resolved requests.
        abort_if(
            $timeOff->status === CleanerTimeOff::STATUS_APPROVED,
            422,
            'Approved time off can only be cancelled by the office.',
        );

        $timeOff->delete();

        return $this->message('Time off request withdrawn.');
    }

    private function notifyAdmins(CleanerTimeOff $timeOff): void
    {
        $admins = User::whereIn('role', [UserRole::Admin->value, UserRole::SuperAdmin->value])
            ->where('is_active', true)
            ->get();

        Notification::send($admins, new TimeOffNotification($timeOff, 'timeoff_requested'));
    }

    private function cleaner(Request $request): Cleaner
    {
        $cleaner = $request->user()->cleaner;

        abort_if($cleaner === null, 403, 'No cleaner profile found for this account.');

        return $cleaner;
    }
}
