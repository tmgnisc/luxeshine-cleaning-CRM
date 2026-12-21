<?php

namespace Tests\Feature\Admin;

use App\Mail\AdminComposedMail;
use App\Models\Cleaner;
use App\Models\Customer;
use App\Models\SentEmail;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class AdminMailTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_can_send_an_email_and_it_is_recorded(): void
    {
        Mail::fake();
        $admin = User::factory()->admin()->create();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/mail', [
                'to' => ['client@example.com'],
                'cc' => ['manager@example.com'],
                'subject' => 'Your booking is confirmed',
                'body' => "Hello,\n\nThanks for booking with LuxeShine.",
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'sent')
            ->assertJsonPath('data.subject', 'Your booking is confirmed');

        Mail::assertSent(AdminComposedMail::class, function (AdminComposedMail $mail) {
            return $mail->hasTo('client@example.com')
                && $mail->hasCc('manager@example.com')
                && $mail->subjectLine === 'Your booking is confirmed';
        });

        $this->assertDatabaseHas('sent_emails', [
            'sender_id' => $admin->id,
            'subject' => 'Your booking is confirmed',
            'status' => 'sent',
        ]);
    }

    public function test_sending_requires_recipient_subject_and_body(): void
    {
        $admin = User::factory()->admin()->create();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/mail', [
                'to' => [],
                'subject' => '',
                'body' => '',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['to', 'subject', 'body']);
    }

    public function test_invalid_recipient_email_is_rejected(): void
    {
        $admin = User::factory()->admin()->create();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/mail', [
                'to' => ['not-an-email'],
                'subject' => 'Hi',
                'body' => 'Test',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['to.0']);
    }

    public function test_sent_history_lists_newest_first(): void
    {
        $admin = User::factory()->admin()->create();

        SentEmail::create([
            'sender_id' => $admin->id, 'to' => ['a@example.com'], 'subject' => 'Older',
            'body' => 'x', 'status' => 'sent', 'sent_at' => now()->subDay(),
        ]);
        SentEmail::create([
            'sender_id' => $admin->id, 'to' => ['b@example.com'], 'subject' => 'Newer',
            'body' => 'y', 'status' => 'sent', 'sent_at' => now(),
        ]);

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/mail')
            ->assertOk()
            ->assertJsonPath('data.0.subject', 'Newer')
            ->assertJsonPath('data.1.subject', 'Older');
    }

    public function test_non_admin_cannot_access_mail_endpoints(): void
    {
        $customer = User::factory()->create(['role' => 'customer']);

        $this->actingAs($customer)
            ->postJson('/api/v1/admin/mail', [
                'to' => ['x@example.com'], 'subject' => 'Hi', 'body' => 'Test',
            ])
            ->assertForbidden();
    }

    public function test_contacts_returns_customers_and_staff(): void
    {
        $admin = User::factory()->admin()->create();
        $customer = Customer::factory()->create();
        $customer->user->update(['name' => 'Pat Client', 'email' => 'pat@example.com']);
        $cleaner = Cleaner::factory()->create();
        $cleaner->user->update(['name' => 'Sam Staff', 'email' => 'sam@example.com']);

        $contacts = $this->actingAs($admin)
            ->getJson('/api/v1/admin/mail/contacts')
            ->assertOk()
            ->json('data');

        $byEmail = collect($contacts)->keyBy('email');
        $this->assertSame('customer', $byEmail['pat@example.com']['type'] ?? null);
        $this->assertSame('staff', $byEmail['sam@example.com']['type'] ?? null);
    }
}
