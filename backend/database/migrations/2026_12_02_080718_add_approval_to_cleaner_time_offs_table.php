<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('cleaner_time_offs', function (Blueprint $table) {
            // Time off a cleaner requests starts as "pending" and only blocks
            // availability once an admin approves it. Admins may reject a request
            // or cancel an already-approved one.
            //   pending | approved | rejected | cancelled
            // Existing rows default to "approved" so historical time off keeps working.
            $table->string('status', 10)->default('approved')->after('reason')->index();
            $table->foreignId('reviewed_by')->nullable()->after('status')->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable()->after('reviewed_by');
        });
    }

    public function down(): void
    {
        Schema::table('cleaner_time_offs', function (Blueprint $table) {
            $table->dropConstrainedForeignId('reviewed_by');
            $table->dropIndex(['status']);
            $table->dropColumn(['status', 'reviewed_at']);
        });
    }
};
