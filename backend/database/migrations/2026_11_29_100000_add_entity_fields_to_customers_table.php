<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('customers', function (Blueprint $table) {
            $table->string('entity_type', 20)->default('individual')->after('user_id');
            $table->string('contact_person', 120)->nullable()->after('entity_type');
            $table->string('nzbn', 13)->nullable()->after('contact_person');
            $table->string('contact_id', 60)->nullable()->after('nzbn');
        });
    }

    public function down(): void
    {
        Schema::table('customers', function (Blueprint $table) {
            $table->dropColumn(['entity_type', 'contact_person', 'nzbn', 'contact_id']);
        });
    }
};
