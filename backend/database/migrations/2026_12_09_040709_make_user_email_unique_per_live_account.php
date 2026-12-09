<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Make the email uniqueness apply only to LIVE (non-soft-deleted) users, so
     * deleting a customer/cleaner frees their email for reuse while two live
     * logins can never share one. The original index spanned every row,
     * including soft-deleted ones, which kept a deleted account's email locked
     * forever.
     */
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropUnique(['email']);
        });

        if (DB::connection()->getDriverName() === 'sqlite') {
            // SQLite supports partial indexes directly.
            DB::statement('CREATE UNIQUE INDEX users_email_active_unique ON users (email) WHERE deleted_at IS NULL');

            return;
        }

        // MySQL/MariaDB have no partial indexes. A stored generated column that
        // is NULL for soft-deleted rows lets a plain unique index constrain only
        // live accounts (NULLs are treated as distinct in a unique index).
        DB::statement('ALTER TABLE users ADD COLUMN email_active VARCHAR(190) GENERATED ALWAYS AS (CASE WHEN deleted_at IS NULL THEN email ELSE NULL END) STORED');
        DB::statement('CREATE UNIQUE INDEX users_email_active_unique ON users (email_active)');
    }

    public function down(): void
    {
        if (DB::connection()->getDriverName() === 'sqlite') {
            DB::statement('DROP INDEX IF EXISTS users_email_active_unique');
        } else {
            DB::statement('DROP INDEX users_email_active_unique ON users');
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('email_active');
            });
        }

        Schema::table('users', function (Blueprint $table) {
            $table->unique('email');
        });
    }
};
