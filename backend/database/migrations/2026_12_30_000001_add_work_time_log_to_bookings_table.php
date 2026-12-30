<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A manual, per-job time log the cleaner keeps with Clock in / Clock out.
 * It is deliberately separate from `started_at`/`completed_at` (which are
 * driven by the photo-gated status workflow): this just records the actual
 * minutes worked on each job, and never changes the booking status.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->timestamp('work_started_at')->nullable()->after('completed_at');
            $table->timestamp('work_ended_at')->nullable()->after('work_started_at');
        });
    }

    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropColumn(['work_started_at', 'work_ended_at']);
        });
    }
};
