<?php

namespace App\Console\Commands;

use App\Enums\UserRole;
use App\Models\Customer;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Imports customers from a normalized CSV with the header
 * `name,email,phone,customer_since,notes`. Each row becomes a customer `User`
 * (role customer, random password) plus a `Customer` profile. Rows whose email
 * is blank or already belongs to an existing user are skipped, as are duplicate
 * emails within the file. A random password is set so the account can only be
 * accessed after a password reset / invite.
 */
class ImportCustomers extends Command
{
    protected $signature = 'customers:import {path : Path to the CSV file} {--dry-run : Report what would be imported without writing}';

    protected $description = 'Import customers from a normalized CSV (name,email,phone,customer_since,notes)';

    public function handle(): int
    {
        $path = $this->argument('path');

        if (! is_file($path) || ($handle = fopen($path, 'r')) === false) {
            $this->error("Cannot read file: {$path}");

            return self::FAILURE;
        }

        $header = fgetcsv($handle);
        if ($header === false) {
            $this->error('The file is empty.');
            fclose($handle);

            return self::FAILURE;
        }

        /** @var array<string, int> $cols */
        $cols = array_flip(array_map(fn ($h) => strtolower(trim((string) $h)), $header));
        foreach (['name', 'email'] as $required) {
            if (! isset($cols[$required])) {
                $this->error("Missing required column: {$required}");
                fclose($handle);

                return self::FAILURE;
            }
        }

        $dryRun = (bool) $this->option('dry-run');
        $imported = 0;
        $skipped = 0;
        $seen = [];

        while (($row = fgetcsv($handle)) !== false) {
            $get = fn (string $key): string => trim((string) ($row[$cols[$key] ?? -1] ?? ''));

            $email = strtolower($get('email'));
            $name = $get('name');

            if ($email === '' || ! str_contains($email, '@') || $name === '') {
                $skipped++;

                continue;
            }

            if (isset($seen[$email]) || User::where('email', $email)->exists()) {
                $this->line("  skip (exists): {$email}");
                $skipped++;

                continue;
            }
            $seen[$email] = true;

            $phone = $get('phone') !== '' ? $get('phone') : null;
            $since = $get('customer_since') !== '' ? $get('customer_since') : now()->toDateString();
            $notes = $get('notes') !== '' ? $get('notes') : null;

            if ($dryRun) {
                $imported++;

                continue;
            }

            DB::transaction(function () use ($name, $email, $phone, $since, $notes): void {
                $user = User::create([
                    'name' => $name,
                    'email' => $email,
                    'phone' => $phone,
                    'password' => Str::password(16),
                    'role' => UserRole::Customer,
                    'is_active' => true,
                ]);

                Customer::create([
                    'user_id' => $user->id,
                    'customer_since' => $since,
                    'notes' => $notes,
                ]);
            });

            $imported++;
        }

        fclose($handle);

        $this->newLine();
        $verb = $dryRun ? 'Would import' : 'Imported';
        $this->info("{$verb} {$imported} customer(s); skipped {$skipped}.");

        return self::SUCCESS;
    }
}
