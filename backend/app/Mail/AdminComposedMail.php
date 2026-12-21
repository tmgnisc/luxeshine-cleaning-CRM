<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class AdminComposedMail extends Mailable
{
    use Queueable, SerializesModels;

    /**
     * @param  list<string>  $ccAddresses
     */
    public function __construct(
        public string $subjectLine,
        public string $bodyText,
        public array $ccAddresses = [],
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: $this->subjectLine,
            cc: $this->ccAddresses,
        );
    }

    public function content(): Content
    {
        return new Content(
            markdown: 'emails.admin-composed',
            with: ['bodyText' => $this->bodyText],
        );
    }
}
