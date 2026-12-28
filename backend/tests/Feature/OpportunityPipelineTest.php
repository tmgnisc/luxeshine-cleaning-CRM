<?php

namespace Tests\Feature;

use App\Enums\OpportunitySource;
use App\Enums\OpportunityStage;
use App\Models\Opportunity;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class OpportunityPipelineTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        return User::factory()->admin()->create();
    }

    public function test_a_website_lead_creates_an_opportunity_and_infers_the_paid_source(): void
    {
        $this->postJson('/api/v1/public/leads', [
            'contact_name' => 'Jamie Lee',
            'contact_email' => 'jamie@example.com',
            'contact_phone' => '021555000',
            'gclid' => 'abc123gclid',
            'utm_campaign' => 'spring-sale',
        ])->assertCreated();

        $this->assertDatabaseHas('opportunities', [
            'contact_name' => 'Jamie Lee',
            'stage' => OpportunityStage::NewEnquiry->value,
            'source' => OpportunitySource::GoogleAds->value,
            'gclid' => 'abc123gclid',
        ]);
    }

    public function test_leads_without_a_click_id_are_attributed_to_direct(): void
    {
        $this->postJson('/api/v1/public/leads', ['contact_name' => 'No Tag'])->assertCreated();

        $this->assertDatabaseHas('opportunities', [
            'contact_name' => 'No Tag',
            'source' => OpportunitySource::Direct->value,
        ]);
    }

    public function test_the_board_groups_opportunities_by_stage_in_order(): void
    {
        Opportunity::factory()->stage(OpportunityStage::NewEnquiry)->count(2)->create();
        Opportunity::factory()->stage(OpportunityStage::Won)->create(['value' => 340]);

        $response = $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/opportunities/board')
            ->assertOk();

        $columns = $response->json('data');
        $this->assertCount(7, $columns);
        $this->assertSame('new_enquiry', $columns[0]['stage']);
        $this->assertSame(2, $columns[0]['count']);
        $this->assertSame('won', $columns[4]['stage']);
        $this->assertSame('Quote accepted', $columns[4]['reports_as']);
        $this->assertEqualsWithDelta(340.0, $columns[4]['value'], 0.001);
    }

    public function test_moving_a_card_to_won_records_the_won_time_and_first_response(): void
    {
        $opportunity = Opportunity::factory()->stage(OpportunityStage::NewEnquiry)->create();

        $this->actingAs($this->admin())
            ->patchJson("/api/v1/admin/opportunities/{$opportunity->id}/stage", ['stage' => 'won'])
            ->assertOk()
            ->assertJsonPath('data.stage', 'won')
            ->assertJsonPath('data.is_won', true);

        $fresh = $opportunity->fresh();
        $this->assertNotNull($fresh->won_at);
        $this->assertNotNull($fresh->first_response_at);
    }

    public function test_moving_a_card_back_out_of_won_clears_the_won_time(): void
    {
        $opportunity = Opportunity::factory()->won()->create();

        $this->actingAs($this->admin())
            ->patchJson("/api/v1/admin/opportunities/{$opportunity->id}/stage", ['stage' => 'contacted'])
            ->assertOk();

        $this->assertNull($opportunity->fresh()->won_at);
    }

    public function test_an_admin_can_create_update_and_delete_an_opportunity(): void
    {
        $admin = $this->admin();

        $id = $this->actingAs($admin)
            ->postJson('/api/v1/admin/opportunities', [
                'contact_name' => 'Pat Morgan',
                'value' => 480,
                'source' => 'meta',
            ])
            ->assertCreated()
            ->json('data.id');

        $updated = $this->actingAs($admin)
            ->patchJson("/api/v1/admin/opportunities/{$id}", ['value' => 520])
            ->assertOk()
            ->json('data.value');
        $this->assertEqualsWithDelta(520.0, $updated, 0.001);

        $this->actingAs($admin)
            ->deleteJson("/api/v1/admin/opportunities/{$id}")
            ->assertNoContent();

        $this->assertSoftDeleted('opportunities', ['id' => $id]);
    }

    public function test_dashboard_pipeline_attribution_and_lead_metrics(): void
    {
        Opportunity::factory()->source(OpportunitySource::GoogleAds)->stage(OpportunityStage::NewEnquiry)->count(4)->create();
        Opportunity::factory()->source(OpportunitySource::Meta)->won()->create(['value' => 340]);
        Opportunity::factory()->source(OpportunitySource::TikTok)->stage(OpportunityStage::JobDone)->create(['value' => 285, 'won_at' => now()]);

        $admin = $this->admin();

        $pipeline = $this->actingAs($admin)->getJson('/api/v1/admin/dashboard/pipeline')->assertOk()->json('data');
        $this->assertCount(7, $pipeline);

        $attribution = $this->actingAs($admin)->getJson('/api/v1/admin/dashboard/attribution')->assertOk()->json('data');
        $google = collect($attribution)->firstWhere('source', 'google_ads');
        $this->assertSame(4, $google['leads']);
        $this->assertSame('gclid', $google['click_id']);
        $meta = collect($attribution)->firstWhere('source', 'meta');
        $this->assertSame(1, $meta['won']);
        $this->assertEqualsWithDelta(340.0, $meta['revenue'], 0.001);

        $metrics = $this->actingAs($admin)->getJson('/api/v1/admin/dashboard/lead-metrics')->assertOk()->json('data');
        $this->assertSame(2, $metrics['won_count']);
        $this->assertEqualsWithDelta(625.0, $metrics['won_value'], 0.001);
        $this->assertSame(6, $metrics['enquiries_this_month']);
    }

    public function test_response_time_metrics_are_positive(): void
    {
        // An open lead from 5 days ago that nobody has replied to yet.
        Opportunity::factory()->stage(OpportunityStage::NewEnquiry)->create([
            'created_at' => now()->subDays(5),
            'first_response_at' => null,
        ]);
        // A lead answered 90 minutes after it came in.
        Opportunity::factory()->stage(OpportunityStage::Contacted)->create([
            'created_at' => now()->subHours(3),
            'first_response_at' => now()->subHours(3)->addMinutes(90),
        ]);

        $metrics = $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/dashboard/lead-metrics')
            ->assertOk()
            ->json('data');

        $this->assertSame(1, $metrics['awaiting_first_reply']);
        $this->assertGreaterThanOrEqual(4, $metrics['oldest_wait_days']);
        $this->assertSame(90, $metrics['median_response_minutes']);
    }

    public function test_opportunity_endpoints_are_closed_to_non_admins(): void
    {
        $cleaner = User::factory()->cleaner()->create();

        $this->actingAs($cleaner)
            ->getJson('/api/v1/admin/opportunities/board')
            ->assertForbidden();
    }
}
