<?php

namespace App\Notifications;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

class ResetPasswordNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public function __construct(public string $token) {}

    /**
     * @return array<int, string>
     */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $frontend = rtrim((string) config('app.frontend_url'), '/');
        $url = $frontend.'/reset-password?token='.$this->token.'&email='.urlencode($notifiable->getEmailForPasswordReset());

        return (new MailMessage)
            ->subject('Reset your LuxeShine Cleaning password')
            ->greeting('Hello '.$notifiable->name.',')
            ->line('You are receiving this email because we received a password reset request for your account.')
            ->action('Reset Password', $url)
            ->line('This password reset link will expire in '.$this->expiryLabel().'.')
            ->line('If you did not request a password reset, no further action is required.');
    }

    /**
     * Human-friendly lifetime of the reset link, derived from the broker config.
     */
    private function expiryLabel(): string
    {
        $minutes = (int) config('auth.passwords.users.expire', 2880);

        return $minutes >= 120 ? (intdiv($minutes, 60).' hours') : ($minutes.' minutes');
    }
}
