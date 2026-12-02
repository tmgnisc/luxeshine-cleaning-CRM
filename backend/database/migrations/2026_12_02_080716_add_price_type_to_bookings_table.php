<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            // How the booking is priced:
            //  - hourly:   price_per_hour x duration (the historical default)
            //  - fixed:    an admin-set flat total for this customer
            //  - estimate: a non-binding figure shown to the customer as "estimated"
            //  - tbd:      price agreed after the work is done (set on completion)
            $table->string('price_type', 10)->default('hourly')->after('price_overridden')->index();
        });
    }

    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropIndex(['price_type']);
            $table->dropColumn('price_type');
        });
    }
};
