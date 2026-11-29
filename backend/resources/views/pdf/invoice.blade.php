@php
    $money = fn ($v) => '$'.number_format((float) $v, 2);
    $gstLabel = ['gst15' => 'GST 15%', 'zero' => 'Zero rated', 'exempt' => 'Exempt'];
    $balance = $invoice->balanceDue();
@endphp
<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Invoice {{ $invoice->number }}</title>
<style>
    @page { margin: 36px 40px; }
    * { font-family: DejaVu Sans, sans-serif; }
    body { font-size: 10.5px; color: #1e293b; }
    table { border-collapse: collapse; width: 100%; }
    .muted { color: #64748b; }
    .brand { color: #1F4C85; }
    .title { font-size: 26px; font-weight: bold; letter-spacing: 1px; color: #1F4C85; }
    .box td { vertical-align: top; }
    .meta td { padding: 2px 0; }
    .meta td.k { color: #64748b; padding-right: 12px; text-align: right; }
    .meta td.v { font-weight: bold; text-align: right; }
    .lines th { background: #1F4C85; color: #fff; font-size: 9.5px; text-transform: uppercase; letter-spacing: .5px; padding: 7px 8px; text-align: left; }
    .lines td { padding: 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    .r { text-align: right; }
    .totals td { padding: 4px 8px; }
    .totals .grand td { font-size: 13px; font-weight: bold; border-top: 2px solid #1F4C85; padding-top: 8px; }
    .badge { display: inline-block; padding: 3px 8px; border-radius: 10px; font-size: 9px; font-weight: bold; text-transform: uppercase; }
    .paid { background: #ccfbf1; color: #115e59; }
    .due { background: #fef3c7; color: #92400e; }
    .section-title { font-size: 9px; text-transform: uppercase; letter-spacing: .6px; color: #64748b; margin-bottom: 4px; }
    .panel { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px 12px; }
</style>
</head>
<body>

<table class="box">
    <tr>
        <td style="width: 55%;">
            @if ($logo)
                <img src="{{ $logo }}" style="height: 54px; margin-bottom: 8px;">
            @endif
            <div style="font-size: 13px; font-weight: bold;" class="brand">{{ $business['name'] }}</div>
            @if ($business['address'])<div class="muted">{{ $business['address'] }}</div>@endif
            @if ($business['phone'])<div class="muted">{{ $business['phone'] }}</div>@endif
            @if ($business['email'])<div class="muted">{{ $business['email'] }}</div>@endif
            @if ($business['gst_number'])<div class="muted">GST No: {{ $business['gst_number'] }}</div>@endif
        </td>
        <td style="width: 45%; text-align: right;">
            <div class="title">{{ $invoice->tax_mode === 'inclusive' || $invoice->gst_total > 0 ? 'TAX INVOICE' : 'INVOICE' }}</div>
            <table class="meta" style="width: auto; margin-left: auto; margin-top: 8px;">
                <tr><td class="k">Invoice number</td><td class="v">{{ $invoice->number }}</td></tr>
                <tr><td class="k">Issue date</td><td class="v">{{ $invoice->issue_date->format('d/m/Y') }}</td></tr>
                <tr><td class="k">Due date</td><td class="v">{{ $invoice->due_date->format('d/m/Y') }}</td></tr>
                @if ($invoice->customer_po)
                    <tr><td class="k">Customer PO</td><td class="v">{{ $invoice->customer_po }}</td></tr>
                @endif
            </table>
            <div style="margin-top: 8px;">
                @if ($balance <= 0 && $invoice->total > 0)
                    <span class="badge paid">Paid</span>
                @else
                    <span class="badge due">Balance due {{ $money($balance) }}</span>
                @endif
            </div>
        </td>
    </tr>
</table>

<table style="margin-top: 22px;">
    <tr>
        <td style="width: 55%; vertical-align: top;">
            <div class="section-title">Bill to</div>
            <div style="font-size: 12px; font-weight: bold;">{{ $invoice->bill_to_name }}</div>
            @if ($invoice->bill_to_address)
                <div class="muted">{!! nl2br(e($invoice->bill_to_address)) !!}</div>
            @endif
            @if ($invoice->bill_to_email)<div class="muted">{{ $invoice->bill_to_email }}</div>@endif
            @if ($invoice->bill_to_nzbn)<div class="muted">NZBN: {{ $invoice->bill_to_nzbn }}</div>@endif
        </td>
        <td style="width: 45%;"></td>
    </tr>
</table>

<table class="lines" style="margin-top: 20px;">
    <thead>
        <tr>
            <th style="width: 50%;">Description</th>
            <th class="r">Qty</th>
            <th class="r">Unit price</th>
            <th>GST</th>
            <th class="r">Amount</th>
        </tr>
    </thead>
    <tbody>
        @foreach ($invoice->items as $item)
            <tr>
                <td>{!! nl2br(e($item->description)) !!}</td>
                <td class="r">{{ rtrim(rtrim(number_format((float) $item->quantity, 2), '0'), '.') }}</td>
                <td class="r">{{ $money($item->unit_price) }}</td>
                <td class="muted">{{ $gstLabel[$item->gst_code] ?? $item->gst_code }}</td>
                <td class="r">{{ $money($item->amount) }}</td>
            </tr>
        @endforeach
    </tbody>
</table>

<table style="margin-top: 14px;">
    <tr>
        <td style="width: 55%; vertical-align: top; padding-right: 20px;">
            @if ($invoice->notes)
                <div class="section-title">Notes</div>
                <div>{!! nl2br(e($invoice->notes)) !!}</div>
            @endif
        </td>
        <td style="width: 45%;">
            <table class="totals">
                <tr><td class="muted">Subtotal{{ $invoice->tax_mode === 'inclusive' ? ' (excl. GST)' : '' }}</td><td class="r">{{ $money($invoice->subtotal) }}</td></tr>
                <tr><td class="muted">GST (15%){{ $invoice->tax_mode === 'inclusive' ? ' included' : '' }}</td><td class="r">{{ $money($invoice->gst_total) }}</td></tr>
                <tr class="grand"><td>Total NZD</td><td class="r">{{ $money($invoice->total) }}</td></tr>
                @if ($invoice->amount_paid > 0)
                    <tr><td class="muted">Amount paid</td><td class="r">-{{ $money($invoice->amount_paid) }}</td></tr>
                @endif
                <tr><td style="font-weight: bold;">Balance due</td><td class="r" style="font-weight: bold;">{{ $money($balance) }}</td></tr>
            </table>
        </td>
    </tr>
</table>

@if ($business['payment_details'])
    <div class="panel" style="margin-top: 26px;">
        <div class="section-title">How to pay</div>
        <div>{!! nl2br(e($business['payment_details'])) !!}</div>
        <div class="muted" style="margin-top: 4px;">Please use invoice number <strong>{{ $invoice->number }}</strong> as the payment reference.</div>
    </div>
@endif

<div class="muted" style="margin-top: 30px; text-align: center; font-size: 9px;">Thank you for your business — {{ $business['name'] }}</div>

</body>
</html>
