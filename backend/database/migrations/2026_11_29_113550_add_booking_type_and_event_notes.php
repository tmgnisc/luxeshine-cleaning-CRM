<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            // "work" = a cleaning job; "quote" = a site visit to estimate a quotation.
            $table->string('booking_type', 10)->default('work')->after('reference')->index();
        });

        Schema::table('calendar_events', function (Blueprint $table) {
            // Admin notes on an Airbnb/iCal stay; never touched by the feed sync.
            $table->text('notes')->nullable()->after('status');
        });
    }

    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropIndex(['booking_type']);
            $table->dropColumn('booking_type');
        });

        Schema::table('calendar_events', function (Blueprint $table) {
            $table->dropColumn('notes');
        });
    }
};
