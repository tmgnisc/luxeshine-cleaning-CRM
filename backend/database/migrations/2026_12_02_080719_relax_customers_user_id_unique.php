<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Allow several customer profiles to share one login account (one person /
     * email running multiple sites, e.g. separate offices or houses). The login
     * stays unique on the users table; only the 1:1 user_id link is relaxed to 1:N.
     */
    public function up(): void
    {
        Schema::table('customers', function (Blueprint $table) {
            // The FK uses the unique index, so drop the FK first, swap the unique
            // index for a plain one, then restore the FK.
            $table->dropForeign(['user_id']);
            $table->dropUnique(['user_id']);
            $table->index('user_id');
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnUpdate()->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('customers', function (Blueprint $table) {
            $table->dropForeign(['user_id']);
            $table->dropIndex(['user_id']);
            $table->unique('user_id');
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnUpdate()->cascadeOnDelete();
        });
    }
};
