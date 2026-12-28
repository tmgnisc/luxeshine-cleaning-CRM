<?php

namespace App\Enums;

enum OpportunityStage: string
{
    case NewEnquiry = 'new_enquiry';
    case Contacted = 'contacted';
    case QuoteSent = 'quote_sent';
    case FollowUp = 'follow_up';
    case Won = 'won';
    case JobDone = 'job_done';
    case Lost = 'lost';

    /**
     * @return array<int, string>
     */
    public static function values(): array
    {
        return array_map(fn (self $stage): string => $stage->value, self::cases());
    }

    public function label(): string
    {
        return match ($this) {
            self::NewEnquiry => 'New enquiry',
            self::Contacted => 'Contacted',
            self::QuoteSent => 'Quote sent',
            self::FollowUp => 'Follow up',
            self::Won => 'Won',
            self::JobDone => 'Job done',
            self::Lost => 'Lost',
        };
    }

    /**
     * Display order on the Kanban board.
     */
    public function order(): int
    {
        return match ($this) {
            self::NewEnquiry => 0,
            self::Contacted => 1,
            self::QuoteSent => 2,
            self::FollowUp => 3,
            self::Won => 4,
            self::JobDone => 5,
            self::Lost => 6,
        };
    }

    /**
     * The offline-conversion event this stage reports back to the ad platform,
     * or null when the stage reports nothing. Used by the dashboard today and by
     * real conversion reporting in a later round.
     */
    public function reportsAs(): ?string
    {
        return match ($this) {
            self::QuoteSent => 'Qualified lead',
            self::Won => 'Quote accepted',
            self::JobDone => 'Value adjustment',
            default => null,
        };
    }

    public function isWon(): bool
    {
        return in_array($this, [self::Won, self::JobDone], true);
    }

    public function isLost(): bool
    {
        return $this === self::Lost;
    }

    public function isOpen(): bool
    {
        return ! $this->isWon() && ! $this->isLost();
    }
}
