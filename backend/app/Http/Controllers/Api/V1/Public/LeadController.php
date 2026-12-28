<?php

namespace App\Http\Controllers\Api\V1\Public;

use App\Enums\OpportunityStage;
use App\Http\Concerns\ApiResponses;
use App\Http\Controllers\Controller;
use App\Http\Requests\Public\StoreLeadRequest;
use App\Services\OpportunityService;
use Illuminate\Http\JsonResponse;

/**
 * Website enquiry form. Captures a lead and its ad-attribution (gclid / fbclid /
 * ttclid and UTMs from hidden fields) as a new opportunity at the "new enquiry"
 * stage, so the office can work it through the pipeline.
 */
class LeadController extends Controller
{
    use ApiResponses;

    public function __construct(private readonly OpportunityService $opportunities) {}

    public function store(StoreLeadRequest $request): JsonResponse
    {
        $data = $request->validated();
        $data['stage'] = OpportunityStage::NewEnquiry->value;

        $this->opportunities->create($data);

        return $this->message('Thanks — we have received your enquiry and will be in touch shortly.', 201);
    }
}
