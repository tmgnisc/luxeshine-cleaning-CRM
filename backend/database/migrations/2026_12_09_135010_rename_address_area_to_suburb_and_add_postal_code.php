<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Rename the address `area` column to `suburb` (its real meaning for NZ
     * addresses) and add an optional `postal_code`. Suburb also becomes optional.
     */
    public function up(): void
    {
        Schema::table('addresses', function (Blueprint $table) {
            $table->renameColumn('area', 'suburb');
        });

        Schema::table('addresses', function (Blueprint $table) {
            $table->string('suburb', 120)->nullable()->change();
            $table->string('postal_code', 12)->nullable()->after('city');
        });
    }

    public function down(): void
    {
        Schema::table('addresses', function (Blueprint $table) {
            $table->dropColumn('postal_code');
        });

        Schema::table('addresses', function (Blueprint $table) {
            $table->string('suburb', 120)->nullable(false)->change();
        });

        Schema::table('addresses', function (Blueprint $table) {
            $table->renameColumn('suburb', 'area');
        });
    }
};
