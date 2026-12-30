<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * An optional fixed turnover price for a calendar feed. When a stay from this
 * feed is converted into a job, the booking defaults to this flat price so the
 * office doesn't retype the agreed per-clean rate for each reservation.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendar_feeds', function (Blueprint $table) {
            $table->decimal('fixed_rate', 10, 2)->nullable()->after('customer_id');
        });
    }

    public function down(): void
    {
        Schema::table('calendar_feeds', function (Blueprint $table) {
            $table->dropColumn('fixed_rate');
        });
    }
};
