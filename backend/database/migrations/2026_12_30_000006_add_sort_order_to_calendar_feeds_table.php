<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Manual display order for property calendars, so the office can drag the rows
 * of the multi-calendar up and down into the order they prefer.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendar_feeds', function (Blueprint $table) {
            $table->unsignedInteger('sort_order')->default(0)->after('photos_required')->index();
        });
    }

    public function down(): void
    {
        Schema::table('calendar_feeds', function (Blueprint $table) {
            $table->dropColumn('sort_order');
        });
    }
};
