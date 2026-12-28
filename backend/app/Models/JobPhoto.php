<?php

namespace App\Models;

use App\Enums\JobPhotoType;
use Database\Factories\JobPhotoFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Storage;

#[Fillable([
    'booking_id', 'cleaner_id', 'type', 'disk', 'path', 'original_name', 'size',
])]
class JobPhoto extends Model
{
    /** @use HasFactory<JobPhotoFactory> */
    use HasFactory;

    protected function casts(): array
    {
        return [
            'type' => JobPhotoType::class,
            'size' => 'integer',
        ];
    }

    public function booking(): BelongsTo
    {
        return $this->belongsTo(Booking::class);
    }

    public function cleaner(): BelongsTo
    {
        return $this->belongsTo(Cleaner::class);
    }

    /**
     * Public URL to the stored photo on its disk.
     */
    public function url(): string
    {
        return Storage::disk($this->disk)->url($this->path);
    }
}
