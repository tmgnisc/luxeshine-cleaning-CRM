<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Whether before/after photos are mandatory to start and complete this job.
 * Defaults to true (the existing behaviour); jobs created from a calendar feed
 * inherit the feed's own photo policy.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->boolean('photos_required')->default(true)->after('price_type');
        });
    }

    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropColumn('photos_required');
        });
    }
};
