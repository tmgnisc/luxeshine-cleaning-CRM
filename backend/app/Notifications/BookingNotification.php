<?php

namespace App\Notifications;

use App\Models\Booking;
use App\Services\SettingsService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;
use Illuminate\Support\Facades\Storage;

class BookingNotification extends Notification implements ShouldQueue
{
    use Queueable;

    /**
     * @param  array<string, mixed>  $context
     */
    public function __construct(
        public Booking $booking,
        public string $event,
        public array $context = [],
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
        $content = $this->content();

        return (new MailMessage)
            ->subject($content['subject'])
            ->markdown('emails.booking', [
                'heading' => $content['heading'],
                'greeting' => 'Hello '.$notifiable->name.',',
                'intro' => array_values(array_filter($content['intro'])),
                'outro' => array_values(array_filter($content['outro'])),
                'cta' => $content['cta'],
                'summary' => $content['summary'] ? $this->summaryRows() : null,
                'cleaner' => $content['cleaner'] ? $this->cleanerCard() : null,
            ]);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        $content = $this->content();

        return [
            'event' => $this->event,
            'title' => $content['subject'],
            'message' => $content['intro'][0] ?? '',
            'booking_id' => $this->booking->id,
            'booking_reference' => $this->booking->reference,
            'scheduled_date' => $this->booking->scheduled_date?->toDateString(),
        ];
    }

    /**
     * Resolve the per-event email shape.
     *
     * @return array{subject: string, heading: string, intro: array<int, string>, outro: array<int, string>, cta: array{label: string, url: string}|null, summary: bool, cleaner: bool}
     */
    private function content(): array
    {
        $ref = $this->booking->reference;
        $date = $this->longDate();
        $time = substr((string) $this->booking->start_time, 0, 5);
        $service = $this->serviceLabel();
        $cleaner = $this->context['cleaner_name'] ?? $this->booking->cleaner?->user?->name;

        $customerLink = $this->customerLink();
        $cleanerLink = $this->link('View job', '/cleaner/jobs/'.$this->booking->id);
        $reviewLink = $this->link('Leave a review', '/account/bookings/'.$this->booking->id.'?review=1');
        $adminLink = $this->link('Open in admin', '/admin/bookings/'.$this->booking->id);
        $help = $this->supportLine();

        return match ($this->event) {
            'booking_received' => [
                'subject' => "We've received your booking $ref",
                'heading' => 'Thanks for your booking!',
                'intro' => ["Thanks for booking $service with us. We've received the details below and your booking is now pending confirmation — we'll email you again the moment it's confirmed."],
                'outro' => [$help],
                'cta' => $customerLink, 'summary' => true, 'cleaner' => false,
            ],
            'booking_confirmed' => [
                'subject' => "Your booking $ref is confirmed",
                'heading' => "You're all booked in",
                'intro' => ["Good news — your $service booking is confirmed.", $cleaner ? "Your cleaner will be $cleaner." : 'A cleaner will be assigned to you shortly.'],
                'outro' => [$help],
                'cta' => $customerLink, 'summary' => true, 'cleaner' => false,
            ],
            'booking_rescheduled' => [
                'subject' => "Your booking $ref has been rescheduled",
                'heading' => 'Your booking has a new time',
                'intro' => ["Your $service booking has been moved. Here are the up-to-date details:"],
                'outro' => [$help],
                'cta' => $customerLink, 'summary' => true, 'cleaner' => false,
            ],
            'reschedule_requested' => [
                'subject' => "Reschedule request received for $ref",
                'heading' => 'We got your reschedule request',
                'intro' => ["We've received your request to reschedule booking $ref.", 'It is now awaiting approval — we will email you as soon as it is confirmed.'],
                'outro' => [$help],
                'cta' => $customerLink, 'summary' => true, 'cleaner' => false,
            ],
            'reschedule_rejected' => [
                'subject' => "Your reschedule request for $ref was declined",
                'heading' => 'Your booking time is unchanged',
                'intro' => ["We were unable to move booking $ref to the requested time, so it stays on $date at $time.", $this->context['reason'] ?? ''],
                'outro' => [$help],
                'cta' => $customerLink, 'summary' => true, 'cleaner' => false,
            ],
            'admin_reschedule_requested' => [
                'subject' => "Reschedule requested by customer: $ref",
                'heading' => 'A customer wants to reschedule',
                'intro' => ["A customer has asked to reschedule booking $ref.", isset($this->context['requested']) ? "Requested new slot: {$this->context['requested']}." : ''],
                'outro' => [],
                'cta' => $adminLink, 'summary' => true, 'cleaner' => false,
            ],
            'booking_cancelled' => [
                'subject' => "Your booking $ref has been cancelled",
                'heading' => 'Your booking has been cancelled',
                'intro' => ["Your $service booking for $date has been cancelled.", $this->context['reason'] ?? '', 'If this was a mistake, just get in touch and we will be happy to re-book you.'],
                'outro' => [$help],
                'cta' => $customerLink, 'summary' => false, 'cleaner' => false,
            ],
            'booking_reminder', 'booking_three_day_reminder' => [
                'subject' => "Reminder: your clean is coming up ($ref)",
                'heading' => 'Your clean is in a few days',
                'intro' => ["This is a friendly reminder that your $service booking is scheduled for $date at $time.", 'Please make sure we can access the property at the booked time.'],
                'outro' => [$help],
                'cta' => $customerLink, 'summary' => true, 'cleaner' => false,
            ],
            'booking_morning' => [
                'subject' => "Your clean is today ($ref)",
                'heading' => 'Your cleaner is on the way today',
                'intro' => [
                    "Today's the day! Your $service booking is scheduled for $time.",
                    $cleaner ? "$cleaner will be looking after you today — here's a little about them:" : 'Your cleaner will be with you at the booked time.',
                ],
                'outro' => [$help],
                'cta' => $customerLink, 'summary' => true, 'cleaner' => $this->booking->cleaner !== null,
            ],
            'booking_completed' => [
                'subject' => "Your booking $ref is complete",
                'heading' => 'Thanks for choosing us!',
                'intro' => ["We hope you're delighted with your $service. Your booking $ref is now complete.", "We'd love to hear how it went — it only takes a moment to leave a review."],
                'outro' => [],
                'cta' => $reviewLink, 'summary' => false, 'cleaner' => false,
            ],
            'job_assigned' => [
                'subject' => "New job assigned: $ref",
                'heading' => 'You have a new job',
                'intro' => ["You've been assigned a $service job. The details are below."],
                'outro' => [],
                'cta' => $cleanerLink, 'summary' => true, 'cleaner' => false,
            ],
            'job_unassigned' => [
                'subject' => "Job $ref has been unassigned",
                'heading' => 'A job has been removed from your schedule',
                'intro' => ["You've been unassigned from the $service job on $date."],
                'outro' => [],
                'cta' => $cleanerLink, 'summary' => false, 'cleaner' => false,
            ],
            'job_reminder' => [
                'subject' => "Reminder: job $ref coming up",
                'heading' => 'Upcoming job reminder',
                'intro' => ["You have a $service job on $date at $time."],
                'outro' => [],
                'cta' => $cleanerLink, 'summary' => true, 'cleaner' => false,
            ],
            'admin_new_booking' => [
                'subject' => "New website booking: $ref",
                'heading' => 'New booking received',
                'intro' => ["A new $service booking ($ref) was placed for $date at $time."],
                'outro' => [],
                'cta' => $adminLink, 'summary' => true, 'cleaner' => false,
            ],
            'admin_booking_cancelled' => [
                'subject' => "Booking cancelled by customer: $ref",
                'heading' => 'A customer cancelled a booking',
                'intro' => ["Booking $ref for $date was cancelled by the customer.", $this->context['reason'] ?? ''],
                'outro' => [],
                'cta' => $adminLink, 'summary' => false, 'cleaner' => false,
            ],
            'admin_new_review' => [
                'subject' => 'A new review is awaiting moderation',
                'heading' => 'New review to moderate',
                'intro' => ['A customer has left a review that is awaiting moderation.'],
                'outro' => [],
                'cta' => $adminLink, 'summary' => false, 'cleaner' => false,
            ],
            default => [
                'subject' => "Update on booking $ref",
                'heading' => 'Booking update',
                'intro' => ["There is an update on your booking $ref."],
                'outro' => [$help],
                'cta' => $customerLink, 'summary' => true, 'cleaner' => false,
            ],
        };
    }

    /**
     * Facts panel shown in most customer/cleaner emails.
     *
     * @return array<int, array{label: string, value: string}>
     */
    private function summaryRows(): array
    {
        $rows = [
            ['label' => 'Reference', 'value' => (string) $this->booking->reference],
            ['label' => 'When', 'value' => $this->longDate().' at '.substr((string) $this->booking->start_time, 0, 5)],
            ['label' => 'Service', 'value' => $this->serviceLabel()],
            ['label' => 'Duration', 'value' => rtrim(rtrim(number_format((float) $this->booking->duration_hours, 1), '0'), '.').' hours'],
        ];

        $address = $this->addressLine();
        if ($address !== null) {
            $rows[] = ['label' => 'Address', 'value' => $address];
        }

        $cleaner = $this->booking->cleaner?->user?->name;
        if ($cleaner !== null) {
            $rows[] = ['label' => 'Cleaner', 'value' => $cleaner];
        }

        return $rows;
    }

    /**
     * The assigned cleaner's profile card data, or null when unassigned.
     *
     * @return array{name: string, meta: ?string, bio: ?string, avatar_url: ?string, initials: string}|null
     */
    private function cleanerCard(): ?array
    {
        $cleaner = $this->booking->cleaner;
        $user = $cleaner?->user;

        if ($cleaner === null || $user === null) {
            return null;
        }

        $meta = [];
        if ((int) $cleaner->rating_count > 0) {
            $meta[] = '★ '.number_format((float) $cleaner->rating_avg, 1).' ('.$cleaner->rating_count.' reviews)';
        }
        if ((int) $cleaner->completed_jobs_count > 0) {
            $meta[] = $cleaner->completed_jobs_count.' jobs completed';
        }

        return [
            'name' => $user->name,
            'meta' => $meta === [] ? null : implode('  ·  ', $meta),
            'bio' => $cleaner->bio,
            'avatar_url' => $user->avatar_path ? url(Storage::url($user->avatar_path)) : null,
            'initials' => $user->initials(),
        ];
    }

    private function customerLink(): array
    {
        if (! empty($this->booking->guest_token)) {
            return $this->link('View or change your booking', '/guest/bookings/'.$this->booking->guest_token);
        }

        return $this->link('View your booking', '/account/bookings/'.$this->booking->id);
    }

    /**
     * @return array{label: string, url: string}
     */
    private function link(string $label, string $path): array
    {
        $frontend = rtrim((string) config('app.frontend_url'), '/');

        return ['label' => $label, 'url' => $frontend.$path];
    }

    private function serviceLabel(): string
    {
        if ($this->booking->relationLoaded('services') && $this->booking->services->isNotEmpty()) {
            return $this->booking->services->pluck('name')->join(', ');
        }

        return $this->booking->service?->name ?? 'your service';
    }

    private function addressLine(): ?string
    {
        $snapshot = $this->booking->address_snapshot;

        if (! is_array($snapshot)) {
            return null;
        }

        $parts = array_filter([
            $snapshot['line1'] ?? null,
            $snapshot['line2'] ?? null,
            // `area` is the pre-rename key kept on historical snapshots.
            $snapshot['suburb'] ?? $snapshot['area'] ?? null,
            $snapshot['city'] ?? null,
            $snapshot['postal_code'] ?? null,
        ]);

        return $parts === [] ? null : implode(', ', $parts);
    }

    private function longDate(): string
    {
        return $this->booking->scheduled_date
            ? $this->booking->scheduled_date->format('l, j F Y')
            : '';
    }

    private function supportLine(): string
    {
        $phone = (string) (app(SettingsService::class)->string('support_phone', ''));
        $email = (string) (app(SettingsService::class)->string('support_email', ''));

        $contacts = array_filter([$phone, $email]);

        return $contacts === []
            ? 'Need to make a change? Just reply to this email and our team will help.'
            : 'Need a hand? Contact us on '.implode(' or ', $contacts).'.';
    }
}
