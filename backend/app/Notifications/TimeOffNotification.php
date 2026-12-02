<?php

namespace App\Notifications;

use App\Models\CleanerTimeOff;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

class TimeOffNotification extends Notification implements ShouldQueue
{
    use Queueable;

    /**
     * @param  'timeoff_requested'|'timeoff_approved'|'timeoff_rejected'|'timeoff_cancelled'  $event
     */
    public function __construct(
        public CleanerTimeOff $timeOff,
        public string $event,
    ) {}

    /**
     * @return array<int, string>
     */
    public function via(object $notifiable): array
    {
        return ['mail', 'database'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        [$subject, $lines, $cta] = $this->content();
        $mail = (new MailMessage)->subject($subject)->greeting('Hello '.$notifiable->name.',');

        foreach ($lines as $line) {
            if ($line !== '') {
                $mail->line($line);
            }
        }

        if ($cta !== null) {
            $mail->action($cta['label'], $cta['url']);
        }

        return $mail;
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        [$subject, $lines] = $this->content();

        return [
            'event' => $this->event,
            'title' => $subject,
            'message' => $lines[0] ?? '',
            'time_off_id' => $this->timeOff->id,
            'cleaner_id' => $this->timeOff->cleaner_id,
        ];
    }

    /**
     * @return array{0: string, 1: array<int, string>, 2: array{label: string, url: string}|null}
     */
    private function content(): array
    {
        $from = $this->timeOff->start_date?->toDateString();
        $to = $this->timeOff->end_date?->toDateString();
        $range = $from === $to ? $from : "$from to $to";
        $cleaner = $this->timeOff->cleaner?->user?->name ?? 'A cleaner';
        $frontend = rtrim((string) config('app.frontend_url'), '/');

        $cleanerLink = ['label' => 'View availability', 'url' => $frontend.'/cleaner/availability'];
        $adminLink = ['label' => 'Review time off', 'url' => $frontend.'/admin/staff'];

        return match ($this->event) {
            'timeoff_requested' => ["Time-off request from $cleaner", [
                "$cleaner has requested time off for $range.",
                'It is awaiting your approval.',
            ], $adminLink],
            'timeoff_approved' => ['Your time-off request was approved', [
                "Your time off for $range has been approved.",
            ], $cleanerLink],
            'timeoff_rejected' => ['Your time-off request was declined', [
                "Your time-off request for $range was not approved.",
            ], $cleanerLink],
            'timeoff_cancelled' => ['Your approved time off was cancelled', [
                "Your previously approved time off for $range has been cancelled by the office.",
            ], $cleanerLink],
            default => ['Time-off update', ["There is an update to your time off for $range."], $cleanerLink],
        };
    }
}
