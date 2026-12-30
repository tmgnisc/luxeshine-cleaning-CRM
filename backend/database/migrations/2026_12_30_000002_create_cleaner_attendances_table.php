<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Employee attendance: one shift per cleaner per day. The cleaner clocks in
 * when their day starts and clocks out at the end; the pair of timestamps is
 * the day's worked span. Kept separate from per-job time logs on bookings.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cleaner_attendances', function (Blueprint $table) {
            $table->id();
            $table->foreignId('cleaner_id')->constrained('cleaners')->cascadeOnUpdate()->cascadeOnDelete();
            $table->date('work_date');
            $table->timestamp('clock_in_at');
            $table->timestamp('clock_out_at')->nullable();
            $table->timestamps();

            // One shift row per cleaner per day.
            $table->unique(['cleaner_id', 'work_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cleaner_attendances');
    }
};
