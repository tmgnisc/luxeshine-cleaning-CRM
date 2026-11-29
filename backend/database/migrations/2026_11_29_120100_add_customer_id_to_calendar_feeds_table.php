<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendar_feeds', function (Blueprint $table) {
            // The property owner we bill for cleans at this listing (prefills bookings made from the calendar).
            $table->foreignId('customer_id')->nullable()->after('location')->constrained('customers')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('calendar_feeds', function (Blueprint $table) {
            $table->dropConstrainedForeignId('customer_id');
        });
    }
};
