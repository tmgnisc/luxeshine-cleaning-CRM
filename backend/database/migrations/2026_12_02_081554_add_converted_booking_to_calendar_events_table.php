<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendar_events', function (Blueprint $table) {
            // Set once an Airbnb/iCal stay has been turned into a real cleaning job,
            // so the same stay is not converted twice.
            $table->foreignId('converted_booking_id')->nullable()->after('notes')
                ->constrained('bookings')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('calendar_events', function (Blueprint $table) {
            $table->dropConstrainedForeignId('converted_booking_id');
        });
    }
};
