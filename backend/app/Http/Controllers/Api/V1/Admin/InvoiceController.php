<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Concerns\ApiResponses;
use App\Http\Concerns\HandlesResourceQueries;
use App\Http\Controllers\Controller;
use App\Http\Requests\Admin\SaveInvoiceRequest;
use App\Http\Resources\InvoiceResource;
use App\Models\Invoice;
use App\Services\ActivityLogger;
use App\Services\InvoiceService;
use App\Services\SettingsService;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class InvoiceController extends Controller
{
    use ApiResponses, HandlesResourceQueries;

    public function __construct(
        private readonly InvoiceService $invoices,
        private readonly SettingsService $settings,
        private readonly ActivityLogger $activity,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $query = Invoice::query()
            ->with('customer.user')
            ->when($request->filled('customer_id'), fn ($q) => $q->where('customer_id', $request->integer('customer_id')))
            ->when($request->filled('booking_id'), fn ($q) => $q->where('booking_id', $request->integer('booking_id')))
            ->when($request->filled('search'), function ($q) use ($request) {
                $term = '%'.$request->string('search').'%';
                $q->where(fn ($w) => $w->where('number', 'like', $term)
                    ->orWhere('bill_to_name', 'like', $term)
                    ->orWhere('customer_po', 'like', $term));
            })
            ->orderByDesc('issue_date')
            ->orderByDesc('id');

        return $this->paginated($query->paginate($this->perPage($request)), InvoiceResource::class);
    }

    /** Defaults for a new invoice form (next number, due date offset). */
    public function defaults(): JsonResponse
    {
        $days = $this->invoices->defaultDueDays();

        return $this->ok([
            'number' => $this->invoices->nextNumber(),
            'issue_date' => today()->toDateString(),
            'due_date' => today()->addDays($days)->toDateString(),
            'due_days' => $days,
        ]);
    }

    public function store(SaveInvoiceRequest $request): JsonResponse
    {
        $invoice = $this->invoices->save($request->validated(), null, $request->user()?->id);
        $this->activity->log('invoice.created', $invoice, ['number' => $invoice->number, 'total' => (float) $invoice->total]);

        return $this->created(new InvoiceResource($invoice->load(['customer.user', 'booking'])), 'Invoice created.');
    }

    public function show(Invoice $invoice): JsonResponse
    {
        return $this->ok(new InvoiceResource($invoice->load(['items', 'customer.user', 'booking'])));
    }

    public function update(SaveInvoiceRequest $request, Invoice $invoice): JsonResponse
    {
        $invoice = $this->invoices->save($request->validated(), $invoice);
        $this->activity->log('invoice.updated', $invoice, ['number' => $invoice->number]);

        return $this->ok(new InvoiceResource($invoice->load(['customer.user', 'booking'])), 'Invoice updated.');
    }

    public function destroy(Invoice $invoice): JsonResponse
    {
        $invoice->delete();
        $this->activity->log('invoice.deleted', $invoice, ['number' => $invoice->number]);

        return $this->message('Invoice deleted.');
    }

    public function pdf(Request $request, Invoice $invoice): Response
    {
        $invoice->load('items');
        $settings = $this->settings->all();
        $logoPath = resource_path('images/logo.png');

        $pdf = Pdf::loadView('pdf.invoice', [
            'invoice' => $invoice,
            'business' => [
                'name' => $settings['site_title'] ?? config('app.name'),
                'address' => $settings['office_address'] ?? null,
                'phone' => $settings['support_phone'] ?? null,
                'email' => $settings['support_email'] ?? null,
                'gst_number' => $settings['gst_number'] ?? null,
                'payment_details' => $settings['invoice_payment_details'] ?? null,
            ],
            'logo' => is_file($logoPath) ? 'data:image/png;base64,'.base64_encode((string) file_get_contents($logoPath)) : null,
        ])->setPaper('a4')->setOption('isFontSubsettingEnabled', true);

        $filename = 'Invoice-'.$invoice->number.'.pdf';

        return $request->boolean('inline') ? $pdf->stream($filename) : $pdf->download($filename);
    }
}
