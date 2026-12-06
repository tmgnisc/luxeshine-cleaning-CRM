<?php

namespace App\Console\Commands;

use App\Enums\BookingStatus;
use App\Models\Booking;
use App\Services\BookingNotifier;
use Illuminate\Console\Command;

class SendBookingReminders extends Command
{
    protected $signature = 'bookings:send-reminders';

    protected $description = 'Send the 3-days-before reminder and the morning-of email for upcoming bookings.';

    /**
     * Active bookings still due to happen — the only ones worth reminding about.
     *
     * @var array<int, string>
     */
    private const ACTIVE = [
        BookingStatus::Pending->value,
        BookingStatus::Confirmed->value,
        BookingStatus::InProgress->value,
    ];

    public function handle(BookingNotifier $notifier): int
    {
        $threeDay = $this->sendThreeDayReminders($notifier);
        $morning = $this->sendMorningReminders($notifier);

        $this->info("Sent {$threeDay} three-day reminder(s) and {$morning} morning-of email(s).");

        return self::SUCCESS;
    }

    /**
     * Reminder three days before the clean, sent once per booking.
     */
    private function sendThreeDayReminders(BookingNotifier $notifier): int
    {
        $bookings = Booking::query()
            ->with(['customer.user', 'service', 'services', 'cleaner.user'])
            ->whereIn('status', self::ACTIVE)
            ->whereNull('reminder_sent_at')
            ->whereDate('scheduled_date', today()->addDays(3)->toDateString())
            ->get();

        foreach ($bookings as $booking) {
            $notifier->customer($booking, 'booking_three_day_reminder');

            if ($booking->cleaner_id !== null) {
                $notifier->cleaner($booking, 'job_reminder');
            }

            $booking->forceFill(['reminder_sent_at' => now()])->save();
        }

        return $bookings->count();
    }

    /**
     * Final email on the morning of the clean, introducing the assigned cleaner.
     * Sent once per booking.
     */
    private function sendMorningReminders(BookingNotifier $notifier): int
    {
        $bookings = Booking::query()
            ->with(['customer.user', 'service', 'services', 'cleaner.user'])
            ->whereIn('status', self::ACTIVE)
            ->whereNull('morning_reminder_sent_at')
            ->whereDate('scheduled_date', today()->toDateString())
            ->get();

        foreach ($bookings as $booking) {
            $notifier->customer($booking, 'booking_morning');

            if ($booking->cleaner_id !== null) {
                $notifier->cleaner($booking, 'job_reminder');
            }

            $booking->forceFill(['morning_reminder_sent_at' => now()])->save();
        }

        return $bookings->count();
    }
}
