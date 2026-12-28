<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\OpportunityStage;
use App\Http\Concerns\ApiResponses;
use App\Http\Concerns\HandlesResourceQueries;
use App\Http\Controllers\Controller;
use App\Http\Requests\Admin\MoveOpportunityStageRequest;
use App\Http\Requests\Admin\StoreOpportunityRequest;
use App\Http\Requests\Admin\UpdateOpportunityRequest;
use App\Http\Resources\OpportunityResource;
use App\Models\Opportunity;
use App\Services\OpportunityService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class OpportunityController extends Controller
{
    use ApiResponses, HandlesResourceQueries;

    public function __construct(private readonly OpportunityService $opportunities) {}

    public function index(Request $request): JsonResponse
    {
        $query = Opportunity::query()
            ->with(['service', 'assignee', 'customer.user'])
            ->when($request->filled('stage'), fn ($q) => $q->where('stage', $request->string('stage')))
            ->when($request->filled('source'), fn ($q) => $q->where('source', $request->string('source')))
            ->when($request->filled('search'), function ($q) use ($request) {
                $term = '%'.$request->string('search').'%';
                $q->where(fn ($w) => $w->where('contact_name', 'like', $term)
                    ->orWhere('contact_email', 'like', $term)
                    ->orWhere('reference', 'like', $term));
            });

        $this->applySort($query, $request, ['created_at', 'value', 'updated_at'], 'created_at');

        return $this->paginated($query->paginate($this->perPage($request)), OpportunityResource::class);
    }

    /**
     * The Kanban board: every opportunity grouped by stage, each stage carrying
     * its order, label and the offline-conversion event it reports back.
     */
    public function board(Request $request): JsonResponse
    {
        $opportunities = Opportunity::query()
            ->with(['service', 'assignee', 'customer.user'])
            ->orderByDesc('updated_at')
            ->get();

        $columns = collect(OpportunityStage::cases())
            ->sortBy(fn (OpportunityStage $stage) => $stage->order())
            ->map(function (OpportunityStage $stage) use ($opportunities) {
                $cards = $opportunities->where('stage', $stage);

                return [
                    'stage' => $stage->value,
                    'label' => $stage->label(),
                    'reports_as' => $stage->reportsAs(),
                    'count' => $cards->count(),
                    'value' => round((float) $cards->sum('value'), 2),
                    'opportunities' => OpportunityResource::collection($cards->values()),
                ];
            })
            ->values();

        return $this->ok($columns);
    }

    public function show(Opportunity $opportunity): JsonResponse
    {
        $opportunity->load(['service', 'assignee', 'customer.user', 'booking']);

        return $this->ok(new OpportunityResource($opportunity));
    }

    public function store(StoreOpportunityRequest $request): JsonResponse
    {
        $opportunity = $this->opportunities->create($request->validated());

        return $this->created(new OpportunityResource($opportunity->load(['service', 'assignee'])), 'Opportunity created.');
    }

    public function update(UpdateOpportunityRequest $request, Opportunity $opportunity): JsonResponse
    {
        $data = $request->validated();

        // A stage change must go through the service so lifecycle timestamps stay correct.
        if (array_key_exists('stage', $data) && $data['stage'] !== $opportunity->stage->value) {
            $this->opportunities->moveToStage($opportunity, OpportunityStage::from($data['stage']), $data['lost_reason'] ?? null);
            unset($data['stage'], $data['lost_reason']);
        }

        if ($data !== []) {
            $opportunity->update($data);
        }

        return $this->ok(new OpportunityResource($opportunity->fresh()->load(['service', 'assignee', 'customer.user'])), 'Opportunity updated.');
    }

    public function moveStage(MoveOpportunityStageRequest $request, Opportunity $opportunity): JsonResponse
    {
        $this->opportunities->moveToStage(
            $opportunity,
            OpportunityStage::from($request->string('stage')->value()),
            $request->input('lost_reason'),
        );

        return $this->ok(new OpportunityResource($opportunity->fresh()->load(['service', 'assignee', 'customer.user'])), 'Opportunity moved.');
    }

    public function destroy(Opportunity $opportunity): JsonResponse
    {
        $opportunity->delete();

        return $this->noContent();
    }
}
