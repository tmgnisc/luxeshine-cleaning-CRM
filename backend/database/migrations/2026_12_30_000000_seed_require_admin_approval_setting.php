<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Backfill the `require_admin_approval` setting for existing deployments.
 *
 * Deploys never run seeders, so the row this feature relies on would otherwise
 * be missing in production and the admin toggle would read as off even though
 * the code defaults the gate on. Inserting it here keeps the stored value and
 * the admin UI in step. Existing rows (e.g. after re-seeding) are left alone.
 */
return new class extends Migration
{
    public function up(): void
    {
        $exists = DB::table('settings')->where('key', 'require_admin_approval')->exists();

        if (! $exists) {
            DB::table('settings')->insert([
                'key' => 'require_admin_approval',
                'value' => '1',
                'type' => 'bool',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        DB::table('settings')->where('key', 'require_admin_approval')->delete();
    }
};
