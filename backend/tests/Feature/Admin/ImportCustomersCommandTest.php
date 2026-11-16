<?php

namespace Tests\Feature\Admin;

use App\Models\Customer;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ImportCustomersCommandTest extends TestCase
{
    use RefreshDatabase;

    public function test_it_imports_customers_and_skips_blank_and_duplicate_emails(): void
    {
        User::factory()->customer()->create(['email' => 'existing@example.test']);

        $csv = tempnam(sys_get_temp_dir(), 'cust');
        file_put_contents($csv, implode("\n", [
            'name,email,phone,customer_since,notes',
            'Alice Fresh,alice@example.test,021 111 2222,2026-01-05,Imported from HubSpot',
            'Dup One,existing@example.test,,,already a user',
            'No Email,,,,missing',
            'Alice Again,alice@example.test,,,duplicate within file',
        ])."\n");

        $this->artisan('customers:import', ['path' => $csv])->assertSuccessful();

        @unlink($csv);

        // Only Alice became a new customer (blank + both duplicates skipped).
        $this->assertSame(1, Customer::count());
        $this->assertSame(1, User::where('email', 'alice@example.test')->count());
        $this->assertDatabaseHas('users', ['email' => 'alice@example.test', 'phone' => '021 111 2222']);
    }

    public function test_dry_run_writes_nothing(): void
    {
        $csv = tempnam(sys_get_temp_dir(), 'cust');
        file_put_contents($csv, "name,email\nBob Test,bob@example.test\n");

        $this->artisan('customers:import', ['path' => $csv, '--dry-run' => true])->assertSuccessful();

        @unlink($csv);

        $this->assertDatabaseMissing('users', ['email' => 'bob@example.test']);
        $this->assertSame(0, Customer::count());
    }
}
