<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('invoices', function (Blueprint $table) {
            $table->id();
            $table->string('number', 30)->unique();
            $table->foreignId('customer_id')->constrained('customers')->cascadeOnUpdate()->restrictOnDelete();
            $table->foreignId('booking_id')->nullable()->constrained('bookings')->nullOnDelete();
            $table->string('customer_po', 60)->nullable();
            $table->date('issue_date');
            $table->date('due_date');
            $table->string('tax_mode', 10)->default('exclusive'); // exclusive | inclusive
            $table->string('status', 10)->default('draft'); // draft | sent | paid | void
            // Snapshot of who we billed, so later customer edits don't rewrite old invoices.
            $table->string('bill_to_name', 190);
            $table->string('bill_to_email', 190)->nullable();
            $table->string('bill_to_nzbn', 13)->nullable();
            $table->text('bill_to_address')->nullable();
            $table->decimal('subtotal', 12, 2)->default(0);
            $table->decimal('gst_total', 12, 2)->default(0);
            $table->decimal('total', 12, 2)->default(0);
            $table->decimal('amount_paid', 12, 2)->default(0);
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['customer_id', 'issue_date']);
        });

        Schema::create('invoice_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('invoice_id')->constrained('invoices')->cascadeOnDelete();
            $table->foreignId('booking_id')->nullable()->constrained('bookings')->nullOnDelete();
            $table->string('description', 500);
            $table->decimal('quantity', 10, 2)->default(1);
            $table->decimal('unit_price', 12, 2)->default(0);
            $table->string('gst_code', 10)->default('gst15'); // gst15 | zero | exempt
            $table->decimal('amount', 12, 2)->default(0); // qty × unit price, as entered (incl. or excl. per invoice tax mode)
            $table->unsignedSmallInteger('position')->default(0);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('invoice_items');
        Schema::dropIfExists('invoices');
    }
};
