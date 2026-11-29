<?php

namespace Tests\Feature\Admin;

use App\Models\Customer;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CustomerManagementTest extends TestCase
{
    use RefreshDatabase;

    public function test_an_admin_can_create_a_customer_with_an_address(): void
    {
        $admin = User::factory()->admin()->create();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/customers', [
                'name' => 'Jane Doe',
                'email' => 'jane@example.test',
                'phone' => '021 555 1234',
                'addresses' => [[
                    'label' => 'Home',
                    'line1' => '12 Lakefront Rd',
                    'area' => 'Two Mile Bay',
                    'city' => 'Taupō',
                    'is_default' => true,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.name', 'Jane Doe')
            ->assertJsonPath('data.addresses.0.line1', '12 Lakefront Rd');

        $this->assertDatabaseHas('addresses', ['line1' => '12 Lakefront Rd', 'is_default' => 1]);
    }

    public function test_an_admin_can_edit_customer_data_and_their_address(): void
    {
        $admin = User::factory()->admin()->create();
        $user = User::factory()->customer()->create();
        $customer = Customer::factory()->create(['user_id' => $user->id]);
        $address = $customer->addresses()->create([
            'label' => 'Home',
            'line1' => 'Old Street',
            'area' => 'Old Area',
            'city' => 'Old City',
            'is_default' => true,
        ]);

        $this->actingAs($admin)
            ->putJson("/api/v1/admin/customers/{$customer->id}", [
                'name' => 'Updated Name',
                'phone' => '027 999 0000',
                'addresses' => [[
                    'id' => $address->id,
                    'label' => 'Home',
                    'line1' => 'New Street 99',
                    'area' => 'New Area',
                    'city' => 'New City',
                    'is_default' => true,
                ]],
            ])
            ->assertOk()
            ->assertJsonPath('data.name', 'Updated Name')
            ->assertJsonPath('data.addresses.0.line1', 'New Street 99');

        // The existing address was updated in place, not duplicated.
        $this->assertSame(1, $customer->addresses()->count());
        $this->assertDatabaseHas('addresses', ['id' => $address->id, 'line1' => 'New Street 99']);
        $this->assertDatabaseMissing('addresses', ['id' => $address->id, 'line1' => 'Old Street']);
    }

    public function test_an_admin_can_export_customers_as_csv(): void
    {
        $admin = User::factory()->admin()->create();
        $user = User::factory()->customer()->create(['name' => 'Export Me', 'email' => 'export@example.test']);
        Customer::factory()->create(['user_id' => $user->id]);

        $response = $this->actingAs($admin)->get('/api/v1/admin/customers/export');

        $response->assertOk();
        $content = $response->streamedContent();
        $this->assertStringContainsString('Export Me', $content);
        $this->assertStringContainsString('export@example.test', $content);
    }

    public function test_only_one_address_stays_default(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = Customer::factory()->create();
        $first = $customer->addresses()->create([
            'label' => 'Home', 'line1' => 'First', 'area' => 'A', 'city' => 'C', 'is_default' => true,
        ]);

        // Add a second address flagged default via the update endpoint.
        $this->actingAs($admin)
            ->putJson("/api/v1/admin/customers/{$customer->id}", [
                'addresses' => [[
                    'label' => 'Office', 'line1' => 'Second', 'area' => 'A', 'city' => 'C', 'is_default' => true,
                ]],
            ])
            ->assertOk();

        $this->assertSame(1, $customer->addresses()->where('is_default', true)->count());
        $this->assertFalse($first->refresh()->is_default);
    }

    public function test_an_admin_can_create_a_company_customer_with_an_nzbn(): void
    {
        $admin = User::factory()->admin()->create();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/customers', [
                'entity_type' => 'company',
                'name' => 'Acme Holdings Ltd',
                'contact_person' => 'Sam Smith',
                'email' => 'accounts@acme.test',
                'nzbn' => '9429 0412 3456 7',
                'contact_id' => 'ACME-01',
            ])
            ->assertCreated()
            ->assertJsonPath('data.entity_type', 'company')
            ->assertJsonPath('data.nzbn', '9429041234567')
            ->assertJsonPath('data.contact_person', 'Sam Smith');

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/customers', [
                'entity_type' => 'company',
                'name' => 'Bad Co',
                'email' => 'bad@co.test',
                'nzbn' => '12345',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('nzbn');
    }

    public function test_customer_list_can_be_sorted_by_newest_and_by_name(): void
    {
        $admin = User::factory()->admin()->create();
        foreach (['Charlie', 'Alice', 'Bob'] as $name) {
            Customer::factory()->create(['user_id' => User::factory()->customer()->create(['name' => $name])->id]);
        }

        $this->actingAs($admin)->getJson('/api/v1/admin/customers?sort=-created_at')
            ->assertOk()
            ->assertJsonPath('data.0.name', 'Bob');

        $this->actingAs($admin)->getJson('/api/v1/admin/customers?sort=name')
            ->assertOk()
            ->assertJsonPath('data.0.name', 'Alice')
            ->assertJsonPath('data.2.name', 'Charlie');
    }

    public function test_a_customer_can_have_additional_emails_and_phones(): void
    {
        $admin = User::factory()->admin()->create();

        $id = $this->actingAs($admin)
            ->postJson('/api/v1/admin/customers', [
                'name' => 'Multi Contact',
                'email' => 'main@example.test',
                'additional_emails' => ['accounts@example.test', ' ', 'owner@example.test'],
                'additional_phones' => ['021 111 2222', ''],
            ])
            ->assertCreated()
            ->assertJsonPath('data.additional_emails', ['accounts@example.test', 'owner@example.test'])
            ->assertJsonPath('data.additional_phones', ['021 111 2222'])
            ->json('data.id');

        $this->actingAs($admin)->getJson('/api/v1/admin/customers?search=accounts@example')
            ->assertOk()
            ->assertJsonPath('data.0.id', $id);

        $this->actingAs($admin)
            ->putJson("/api/v1/admin/customers/{$id}", ['additional_emails' => ['not-an-email']])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('additional_emails.0');

        $this->actingAs($admin)
            ->putJson("/api/v1/admin/customers/{$id}", ['additional_phones' => []])
            ->assertOk()
            ->assertJsonPath('data.additional_phones', []);
    }
}
