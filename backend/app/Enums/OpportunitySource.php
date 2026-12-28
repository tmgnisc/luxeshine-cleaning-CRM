<?php

namespace App\Enums;

enum OpportunitySource: string
{
    case GoogleAds = 'google_ads';
    case Meta = 'meta';
    case TikTok = 'tiktok';
    case Direct = 'direct';
    case Referral = 'referral';
    case Other = 'other';

    /**
     * @return array<int, string>
     */
    public static function values(): array
    {
        return array_map(fn (self $source): string => $source->value, self::cases());
    }

    public function label(): string
    {
        return match ($this) {
            self::GoogleAds => 'Google Ads',
            self::Meta => 'Meta',
            self::TikTok => 'TikTok',
            self::Direct => 'Direct or untagged',
            self::Referral => 'Referral',
            self::Other => 'Other',
        };
    }

    /**
     * The click-id query parameter this source is identified by, or null when
     * the source carries no click id.
     */
    public function clickIdField(): ?string
    {
        return match ($this) {
            self::GoogleAds => 'gclid',
            self::Meta => 'fbclid',
            self::TikTok => 'ttclid',
            default => null,
        };
    }

    /**
     * Infer the paid source from whichever click id is present, falling back to
     * an explicit utm_source hint, then to direct.
     */
    public static function fromAttribution(?string $gclid, ?string $fbclid, ?string $ttclid, ?string $utmSource = null): self
    {
        if (! empty($gclid)) {
            return self::GoogleAds;
        }

        if (! empty($fbclid)) {
            return self::Meta;
        }

        if (! empty($ttclid)) {
            return self::TikTok;
        }

        return match (strtolower((string) $utmSource)) {
            'google', 'google_ads', 'googleads', 'adwords' => self::GoogleAds,
            'facebook', 'meta', 'instagram', 'ig', 'fb' => self::Meta,
            'tiktok', 'tik_tok' => self::TikTok,
            'referral' => self::Referral,
            '' => self::Direct,
            default => self::Other,
        };
    }
}
