<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            // A customer-initiated reschedule is held here until an admin approves it.
            //   none -> no request; pending -> awaiting admin; approved/rejected -> resolved.
            $table->string('reschedule_status', 10)->default('none')->after('status')->index();
            $table->date('reschedule_date')->nullable()->after('reschedule_status');
            $table->time('reschedule_start_time')->nullable()->after('reschedule_date');
            $table->decimal('reschedule_duration_hours', 4, 1)->nullable()->after('reschedule_start_time');
            $table->string('reschedule_reason', 255)->nullable()->after('reschedule_duration_hours');
            $table->timestamp('reschedule_requested_at')->nullable()->after('reschedule_reason');
        });
    }

    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropIndex(['reschedule_status']);
            $table->dropColumn([
                'reschedule_status',
                'reschedule_date',
                'reschedule_start_time',
                'reschedule_duration_hours',
                'reschedule_reason',
                'reschedule_requested_at',
            ]);
        });
    }
};
