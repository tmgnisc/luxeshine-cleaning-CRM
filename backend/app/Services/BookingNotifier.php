<?php

namespace App\Services;

use App\Enums\UserRole;
use App\Models\Booking;
use App\Models\User;
use App\Notifications\BookingNotification;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;
use Throwable;

class BookingNotifier
{
    public function customer(Booking $booking, string $event, array $context = []): void
    {
        $user = $booking->customer?->user;
        $user?->notify(new BookingNotification($booking, $event, $context));
    }

    /**
     * Notify the assigned staff member.
     *
     * Staff notifications (assigned / unassigned / reminder) are delivered
     * immediately rather than queued, so the email is sent even when no queue
     * worker is running. Mail delivery is best-effort: a transport failure
     * (e.g. no sendmail/MTA on the host) is logged but never breaks the
     * admin's assign/reschedule request.
     *
     * @param  array<string, mixed>  $context
     */
    public function cleaner(Booking $booking, string $event, array $context = []): void
    {
        $user = $booking->cleaner?->user;

        if ($user === null) {
            return;
        }

        $notification = new BookingNotification($booking, $event, $context);

        // In-app bell first — this must never be lost, so it is sent on its own.
        $user->notifyNow($notification, ['database']);

        // Email is best-effort: a missing sendmail/MTA must not break the request.
        try {
            $user->notifyNow($notification, ['mail']);
        } catch (Throwable $e) {
            Log::warning('Staff booking email could not be delivered.', [
                'event' => $event,
                'booking_id' => $booking->id,
                'user_id' => $user->id,
                'error' => $e->getMessage(),
            ]);
        }
    }

    public function admins(Booking $booking, string $event, array $context = []): void
    {
        $admins = User::whereIn('role', [UserRole::Admin->value, UserRole::SuperAdmin->value])
            ->where('is_active', true)
            ->get();

        Notification::send($admins, new BookingNotification($booking, $event, $context));
    }
}
