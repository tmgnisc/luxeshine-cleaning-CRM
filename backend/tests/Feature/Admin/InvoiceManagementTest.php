<?php

namespace Tests\Feature\Admin;

use App\Models\Customer;
use App\Models\Invoice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class InvoiceManagementTest extends TestCase
{
    use RefreshDatabase;

    private function companyCustomer(): Customer
    {
        $customer = Customer::factory()->create([
            'user_id' => User::factory()->customer()->create(['name' => 'Tapui Limited'])->id,
            'entity_type' => 'company',
            'nzbn' => '9429041234567',
        ]);
        $customer->addresses()->create([
            'label' => 'Billing', 'line1' => '1b Sinton Row', 'suburb' => 'Nukuhau', 'city' => 'Taupō', 'is_default' => true,
        ]);

        return $customer;
    }

    public function test_an_admin_can_create_a_gst_exclusive_invoice_with_sequential_number(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = $this->companyCustomer();

        $this->actingAs($admin)->getJson('/api/v1/admin/invoices/defaults')
            ->assertOk()
            ->assertJsonPath('data.number', '0001');

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/invoices', [
                'customer_id' => $customer->id,
                'issue_date' => '2026-11-28',
                'due_date' => '2026-12-05',
                'tax_mode' => 'exclusive',
                'amount_paid' => 50,
                'items' => [
                    ['description' => 'Turnover clean', 'quantity' => 2, 'unit_price' => 100, 'gst_code' => 'gst15'],
                    ['description' => 'Bond fee', 'quantity' => 1, 'unit_price' => 20, 'gst_code' => 'exempt'],
                ],
            ])
            ->assertCreated()
            ->assertJsonPath('data.number', '0001')
            ->assertJsonPath('data.subtotal', 220)
            ->assertJsonPath('data.gst_total', 30)
            ->assertJsonPath('data.total', 250)
            ->assertJsonPath('data.balance_due', 200)
            ->assertJsonPath('data.bill_to_nzbn', '9429041234567');

        $this->assertStringContainsString('1b Sinton Row', Invoice::first()->bill_to_address);

        $this->actingAs($admin)->getJson('/api/v1/admin/invoices/defaults')
            ->assertJsonPath('data.number', '0002');
    }

    public function test_gst_inclusive_amounts_extract_gst(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = $this->companyCustomer();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/invoices', [
                'customer_id' => $customer->id,
                'issue_date' => '2026-11-28',
                'due_date' => '2026-12-05',
                'tax_mode' => 'inclusive',
                'items' => [['description' => 'Clean', 'quantity' => 1, 'unit_price' => 115, 'gst_code' => 'gst15']],
            ])
            ->assertCreated()
            ->assertJsonPath('data.subtotal', 100)
            ->assertJsonPath('data.gst_total', 15)
            ->assertJsonPath('data.total', 115);
    }

    public function test_an_invoice_can_be_updated_and_downloaded_as_pdf(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = $this->companyCustomer();
        $payload = [
            'customer_id' => $customer->id,
            'issue_date' => '2026-11-28',
            'due_date' => '2026-12-05',
            'tax_mode' => 'exclusive',
            'items' => [['description' => 'Clean', 'quantity' => 1, 'unit_price' => 100, 'gst_code' => 'gst15']],
        ];
        $id = $this->actingAs($admin)->postJson('/api/v1/admin/invoices', $payload)->json('data.id');

        $this->actingAs($admin)
            ->putJson("/api/v1/admin/invoices/{$id}", [...$payload, 'items' => [
                ['description' => 'Deep clean', 'quantity' => 3, 'unit_price' => 100, 'gst_code' => 'gst15'],
            ]])
            ->assertOk()
            ->assertJsonPath('data.total', 345);

        $this->assertSame(1, Invoice::find($id)->items()->count());

        $response = $this->actingAs($admin)->get("/api/v1/admin/invoices/{$id}/pdf");
        $response->assertOk();
        $this->assertSame('application/pdf', $response->headers->get('content-type'));
        $this->assertStringStartsWith('%PDF', $response->getContent());
    }

    public function test_invoice_requires_at_least_one_line_and_valid_dates(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = $this->companyCustomer();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/invoices', [
                'customer_id' => $customer->id,
                'issue_date' => '2026-11-28',
                'due_date' => '2026-11-01',
                'tax_mode' => 'exclusive',
                'items' => [],
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['items', 'due_date']);
    }

    public function test_customers_cannot_access_invoices(): void
    {
        $customerUser = User::factory()->customer()->create();

        $this->actingAs($customerUser)->getJson('/api/v1/admin/invoices')->assertForbidden();
    }
}
