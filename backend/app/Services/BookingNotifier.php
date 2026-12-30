<?php

namespace App\Services;

use App\Enums\BookingStatus;
use App\Enums\UserRole;
use App\Models\Booking;
use App\Models\User;
use App\Notifications\BookingNotification;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;
use Throwable;

class BookingNotifier
{
    /**
     * Customer-facing events that merely acknowledge a request the customer
     * has just made (a new booking, a reschedule request). While admin
     * approval is required these are held back: the customer only ever hears
     * from us once an admin has signed the booking off (e.g. "booking
     * confirmed"), never the instant they submit a request.
     *
     * @var array<int, string>
     */
    private const HELD_CUSTOMER_EVENTS = ['booking_received', 'reschedule_requested'];

    /**
     * Staff-facing events held while a booking still awaits admin approval.
     * An assigned cleaner is told about a job only once the booking is
     * confirmed, so a still-pending assignment never reaches them.
     *
     * @var array<int, string>
     */
    private const HELD_STAFF_EVENTS = ['job_assigned', 'job_unassigned'];

    public function __construct(private readonly SettingsService $settings) {}

    public function customer(Booking $booking, string $event, array $context = []): void
    {
        if ($this->approvalRequired() && in_array($event, self::HELD_CUSTOMER_EVENTS, true)) {
            return;
        }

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

        // Staff are only ever told about confirmed work: a pending job's
        // assignment email is always held back until the booking is confirmed
        // (which releases it), regardless of the customer-facing approval gate.
        if ($booking->status === BookingStatus::Pending
            && in_array($event, self::HELD_STAFF_EVENTS, true)) {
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

    /**
     * Whether customer/staff emails must wait for an admin to approve the
     * booking. Internal admin alerts are never held — they are how the admin
     * learns there is something to approve.
     */
    private function approvalRequired(): bool
    {
        return $this->settings->bool('require_admin_approval', true);
    }
}
