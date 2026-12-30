<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Per-feed photo policy. When a stay from this feed is converted into a job,
 * the job inherits this flag: true (default) keeps before/after photos
 * mandatory, false makes them optional for that property's turnovers.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendar_feeds', function (Blueprint $table) {
            $table->boolean('photos_required')->default(true)->after('fixed_rate');
        });
    }

    public function down(): void
    {
        Schema::table('calendar_feeds', function (Blueprint $table) {
            $table->dropColumn('photos_required');
        });
    }
};
