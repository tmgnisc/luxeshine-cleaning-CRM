<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            // Tracks the "morning of the clean" email, separate from the earlier
            // reminder (reminder_sent_at), so each booking sends each once.
            $table->timestamp('morning_reminder_sent_at')->nullable()->after('reminder_sent_at');

            // Opaque token that lets a guest (no account) view and manage a
            // one-off booking straight from the link in their confirmation email.
            $table->string('guest_token', 64)->nullable()->unique()->after('source');
        });
    }

    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropColumn('morning_reminder_sent_at');
            $table->dropUnique(['guest_token']);
            $table->dropColumn('guest_token');
        });
    }
};
