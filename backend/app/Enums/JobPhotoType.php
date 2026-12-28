<?php

namespace App\Enums;

enum JobPhotoType: string
{
    case Before = 'before';
    case After = 'after';

    /**
     * @return array<int, string>
     */
    public static function values(): array
    {
        return array_map(fn (self $type): string => $type->value, self::cases());
    }

    public function label(): string
    {
        return ucfirst($this->value);
    }
}
