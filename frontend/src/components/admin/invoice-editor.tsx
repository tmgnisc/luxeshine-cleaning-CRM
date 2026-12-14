"use client";

import { CustomerPicker } from "@/components/admin/customer-picker";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiGetPage, apiSend, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  Booking, Customer, GstCode, Invoice, InvoiceDefaults, InvoiceItem, InvoiceStatus, InvoiceTaxMode,
} from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { ArrowLeft, CheckCircle2, Download, Eye, Loader2, Plus, Trash2, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

const GST_RATE = 0.15;
const GST_CODES: { value: GstCode; label: string }[] = [
  { value: "gst15", label: "GST 15%" },
  { value: "zero", label: "Zero rated" },
  { value: "exempt", label: "Exempt" },
];
const STATUSES: { value: InvoiceStatus; label: string }[] = [
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Awaiting payment" },
  { value: "paid", label: "Paid" },
  { value: "void", label: "Void" },
];
const NO_JOB = "none";

type Line = InvoiceItem & { key: string };

let keySeq = 0;
const newLine = (partial: Partial<InvoiceItem> = {}): Line => ({
  key: `l${++keySeq}`,
  booking_id: null,
  description: "",
  quantity: 1,
  unit_price: 0,
  gst_code: "gst15",
  ...partial,
});

const money = (n: number) => `$${(Number.isFinite(n) ? n : 0).toLocaleString("en-NZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Invoice lines suggested for a completed job. */
function linesFromBooking(b: Booking): Line[] {
  const when = formatDate(b.scheduled_date, "d MMM yyyy");
  const services = b.services ?? [];
  const sum = services.reduce((t, s) => t + Number(s.line_total), 0);
  if (services.length > 1 && Math.abs(sum - Number(b.total_price)) < 0.01) {
    return services.map((s) => newLine({
      booking_id: b.id,
      description: `${s.name} — ${when} (ref ${b.reference})`,
      quantity: Number(s.duration_hours),
      unit_price: Number(s.price_per_hour),
    }));
  }
  const names = services.length ? services.map((s) => s.name).join(", ") : b.service?.name ?? "Cleaning";
  return [newLine({
    booking_id: b.id,
    description: `${names} — ${when} (ref ${b.reference})`,
    quantity: Number(b.duration_hours),
    unit_price: round2(Number(b.total_price) / Math.max(Number(b.duration_hours), 0.01)),
  })];
}

export function InvoiceEditor({
  invoiceId,
  prefillBookingId,
  prefillCustomerId,
}: {
  invoiceId?: number;
  prefillBookingId?: number;
  prefillCustomerId?: number;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const isEdit = invoiceId !== undefined;

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [number, setNumber] = useState("");
  const [customerPo, setCustomerPo] = useState("");
  const [issueDate, setIssueDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [dueDate, setDueDate] = useState(format(addDays(new Date(), 7), "yyyy-MM-dd"));
  const [dueTouched, setDueTouched] = useState(false);
  const [taxMode, setTaxMode] = useState<InvoiceTaxMode>("exclusive");
  const [status, setStatus] = useState<InvoiceStatus>("sent");
  const [lines, setLines] = useState<Line[]>([newLine(), newLine()]);
  const [notes, setNotes] = useState("");
  const [amountPaid, setAmountPaid] = useState("0");
  const [bookingId, setBookingId] = useState<number | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // ── Load existing invoice, or defaults + optional prefill for a new one ──
  const existing = useQuery({
    queryKey: ["admin", "invoice", invoiceId],
    queryFn: () => apiGet<Invoice>(`admin/invoices/${invoiceId}`),
    enabled: isEdit,
  });
  const defaults = useQuery({
    queryKey: ["admin", "invoice-defaults"],
    queryFn: () => apiGet<InvoiceDefaults>("admin/invoices/defaults"),
    enabled: !isEdit,
    staleTime: 0,
  });
  const prefillBooking = useQuery({
    queryKey: ["admin", "booking", prefillBookingId],
    queryFn: () => apiGet<Booking>(`admin/bookings/${prefillBookingId}`),
    enabled: !isEdit && !!prefillBookingId,
  });
  const customerIdToLoad = isEdit ? existing.data?.customer_id : prefillBooking.data?.customer_id ?? prefillCustomerId;
  const detailId = customer?.id ?? customerIdToLoad;
  const customerDetail = useQuery({
    queryKey: ["admin", "customer", detailId],
    queryFn: () => apiGet<Customer>(`admin/customers/${detailId}`),
    enabled: !!detailId,
  });

  useEffect(() => {
    if (hydrated) return;
    if (isEdit) {
      const inv = existing.data;
      if (!inv) return;
      setNumber(inv.number);
      setCustomerPo(inv.customer_po ?? "");
      setIssueDate(inv.issue_date);
      setDueDate(inv.due_date);
      setDueTouched(true);
      setTaxMode(inv.tax_mode);
      setStatus(inv.status);
      setLines((inv.items ?? []).map((i) => newLine(i)));
      setNotes(inv.notes ?? "");
      setAmountPaid(String(inv.amount_paid ?? 0));
      setBookingId(inv.booking_id);
      setHydrated(true);
      return;
    }
    if (!defaults.data) return;
    if (prefillBookingId && !prefillBooking.data) return;
    setNumber(defaults.data.number);
    setIssueDate(defaults.data.issue_date);
    setDueDate(defaults.data.due_date);
    if (prefillBooking.data) {
      setLines(linesFromBooking(prefillBooking.data));
      setBookingId(prefillBooking.data.id);
      if (prefillBooking.data.is_paid) setAmountPaid(String(prefillBooking.data.total_price));
    }
    setHydrated(true);
  }, [hydrated, isEdit, existing.data, defaults.data, prefillBookingId, prefillBooking.data]);

  // Pick up the full customer record (for addresses) once loaded.
  useEffect(() => {
    if (customerDetail.data && (!customer || customer.id === customerDetail.data.id)) setCustomer(customerDetail.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerDetail.data]);

  // Keep due date at issue date + default terms until it's edited by hand.
  const dueDays = defaults.data?.due_days ?? 7;
  useEffect(() => {
    if (!dueTouched && issueDate) setDueDate(format(addDays(parseISO(issueDate), dueDays), "yyyy-MM-dd"));
  }, [issueDate, dueDays, dueTouched]);

  const jobs = useQuery({
    queryKey: ["admin", "customer-bookings", customer?.id],
    queryFn: () => apiGetPage<Booking>(`admin/customers/${customer!.id}/bookings`, { params: { per_page: 50 } }),
    enabled: !!customer,
  });

  // ── Totals ──
  const totals = useMemo(() => {
    let subtotal = 0;
    let gst = 0;
    for (const l of lines) {
      const amount = round2(Number(l.quantity || 0) * Number(l.unit_price || 0));
      if (l.gst_code !== "gst15") { subtotal += amount; continue; }
      if (taxMode === "inclusive") {
        const tax = (amount * GST_RATE) / (1 + GST_RATE);
        subtotal += amount - tax;
        gst += tax;
      } else {
        subtotal += amount;
        gst += amount * GST_RATE;
      }
    }
    subtotal = round2(subtotal);
    gst = round2(gst);
    const total = round2(subtotal + gst);
    return { subtotal, gst, total, balance: round2(Math.max(0, total - Number(amountPaid || 0))) };
  }, [lines, taxMode, amountPaid]);

  const updateLine = (key: string, patch: Partial<InvoiceItem>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const pickJob = (key: string, value: string) => {
    if (value === NO_JOB) return updateLine(key, { booking_id: null });
    const b = jobs.data?.data.find((j) => String(j.id) === value);
    if (!b) return;
    const line = lines.find((l) => l.key === key);
    const [suggested] = linesFromBooking(b);
    updateLine(key, {
      booking_id: b.id,
      ...(line && !line.description.trim() ? { description: suggested.description, quantity: suggested.quantity, unit_price: suggested.unit_price } : {}),
    });
  };

  const filledLines = lines.filter((l) => l.description.trim() !== "");
  const nzbn = customer?.nzbn ?? null;
  const nzbnValid = !!nzbn && /^\d{13}$/.test(nzbn);
  const billingAddress = useMemo(() => {
    const addrs = customer?.addresses ?? [];
    return addrs.find((a) => a.is_default) ?? addrs[0];
  }, [customer]);

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        number: number || null,
        customer_id: customer!.id,
        booking_id: bookingId ?? filledLines.find((l) => l.booking_id)?.booking_id ?? null,
        customer_po: customerPo || null,
        issue_date: issueDate,
        due_date: dueDate,
        tax_mode: taxMode,
        status,
        amount_paid: Number(amountPaid || 0),
        notes: notes || null,
        items: filledLines.map(({ booking_id, description, quantity, unit_price, gst_code }) => ({
          booking_id, description, quantity: Number(quantity || 0), unit_price: Number(unit_price || 0), gst_code,
        })),
      };
      return isEdit
        ? apiSend<Invoice>("put", `admin/invoices/${invoiceId}`, payload)
        : apiSend<Invoice>("post", "admin/invoices", payload);
    },
    onSuccess: (inv) => {
      toast.success(isEdit ? "Invoice saved." : `Invoice ${inv.number} created.`);
      qc.invalidateQueries({ queryKey: ["admin", "invoices"] });
      qc.invalidateQueries({ queryKey: ["admin", "invoice", inv.id] });
      qc.invalidateQueries({ queryKey: ["admin", "invoice-defaults"] });
      if (!isEdit) router.replace(`/admin/invoices/${inv.id}`);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not save invoice."),
  });

  const canSave = !!customer && filledLines.length > 0 && !!issueDate && !!dueDate && !save.isPending;
  const loading = (isEdit && existing.isLoading) || (!isEdit && !hydrated);

  return (
    <div className="space-y-5">
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="outline" size="icon" title="Go back">
            <Link href="/admin/invoices"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <h1 className="text-2xl font-bold">{isEdit ? `Invoice ${number}` : "New invoice"}</h1>
          {isEdit && existing.data ? <InvoiceStatusBadge status={existing.data.display_status} /> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isEdit ? (
            <>
              <Button variant="outline" onClick={() => window.open(`/bff/admin/invoices/${invoiceId}/pdf?inline=1`, "_blank")}>
                <Eye className="h-4 w-4" /> Preview
              </Button>
              <Button variant="outline" onClick={() => window.open(`/bff/admin/invoices/${invoiceId}/pdf`, "_blank")}>
                <Download className="h-4 w-4" /> Download PDF
              </Button>
            </>
          ) : null}
          <Button onClick={() => save.mutate()} disabled={!canSave}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
          </Button>
        </div>
      </div>

      {loading ? (
        <Card className="rounded-2xl p-10 text-center text-sm text-muted-foreground">Loading…</Card>
      ) : (
        <Card className="space-y-6 rounded-2xl p-4 sm:p-6">
          {/* Header fields */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>Customer <span className="text-destructive">*</span></Label>
                <CustomerPicker value={customer} onChange={(c) => { setCustomer(c); }} />
              </div>
              {customer ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  {nzbn ? (
                    nzbnValid
                      ? <span className="flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />Valid NZBN format · {nzbn}</span>
                      : <span className="flex items-center gap-1 text-destructive"><XCircle className="h-3.5 w-3.5" />Invalid NZBN</span>
                  ) : (
                    <span className="text-muted-foreground">No NZBN on file</span>
                  )}
                  {customer.email ? <span className="text-muted-foreground">{customer.email}</span> : null}
                </div>
              ) : null}
              {customer ? (
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">Billing address</p>
                  {billingAddress ? (
                    <p className="whitespace-pre-line text-sm">
                      {[billingAddress.line1, billingAddress.line2, [billingAddress.suburb, billingAddress.city, billingAddress.postal_code].filter(Boolean).join(" "), "New Zealand"].filter(Boolean).join("\n")}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">No address on file — add one from Customers → Edit.</p>
                  )}
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-[auto,1fr] items-center gap-x-3 gap-y-2.5 text-sm lg:ml-auto lg:w-[26rem]">
              <Label className="text-right text-muted-foreground">Invoice number *</Label>
              <Input value={number} onChange={(e) => setNumber(e.target.value)} />
              <Label className="text-right text-muted-foreground">Customer PO number</Label>
              <Input value={customerPo} onChange={(e) => setCustomerPo(e.target.value)} />
              <Label className="text-right text-muted-foreground">Issue date *</Label>
              <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
              <Label className="text-right text-muted-foreground">Due date *</Label>
              <div className="flex items-center gap-2">
                <Input type="date" value={dueDate} onChange={(e) => { setDueDate(e.target.value); setDueTouched(true); }} />
                {issueDate && dueDate ? (
                  <span className="whitespace-nowrap text-xs text-muted-foreground">
                    {differenceInCalendarDays(parseISO(dueDate), parseISO(issueDate))} days
                  </span>
                ) : null}
              </div>
              <Label className="text-right text-muted-foreground">Status</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as InvoiceStatus)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
              </Select>
              <Label className="self-start pt-0.5 text-right text-muted-foreground">Amounts are</Label>
              <div className="space-y-1">
                {(["inclusive", "exclusive"] as const).map((m) => (
                  <label key={m} className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name="tax_mode" className="h-4 w-4 accent-primary" checked={taxMode === m} onChange={() => setTaxMode(m)} />
                    GST {m}
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Lines */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs font-semibold text-muted-foreground">
                  <th className="py-2 pr-2">Description *</th>
                  <th className="w-20 px-2 py-2 text-right">Qty</th>
                  <th className="w-28 px-2 py-2 text-right">Unit price ($) *</th>
                  <th className="w-40 px-2 py-2">Job</th>
                  <th className="w-32 px-2 py-2">GST code *</th>
                  <th className="w-28 px-2 py-2 text-right">Amount ($)</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key} className="border-b align-top">
                    <td className="py-2 pr-2">
                      <Textarea rows={1} value={l.description} onChange={(e) => updateLine(l.key, { description: e.target.value })} className="min-h-9 resize-y" placeholder="e.g. Turnover clean — 12 Lakefront Rd" />
                    </td>
                    <td className="px-2 py-2">
                      <Input type="number" min="0" step="0.5" className="text-right" value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: e.target.value as unknown as number })} />
                    </td>
                    <td className="px-2 py-2">
                      <Input type="number" step="0.01" className="text-right" value={l.unit_price} onChange={(e) => updateLine(l.key, { unit_price: e.target.value as unknown as number })} />
                    </td>
                    <td className="px-2 py-2">
                      <Select value={l.booking_id ? String(l.booking_id) : NO_JOB} onValueChange={(v) => pickJob(l.key, v)} disabled={!customer}>
                        <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_JOB}>No job</SelectItem>
                          {jobs.data?.data.map((b) => (
                            <SelectItem key={b.id} value={String(b.id)}>{b.reference} · {formatDate(b.scheduled_date, "d MMM")}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-2 py-2">
                      <Select value={l.gst_code} onValueChange={(v) => updateLine(l.key, { gst_code: v as GstCode })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>{GST_CODES.map((g) => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}</SelectContent>
                      </Select>
                    </td>
                    <td className="px-2 py-2 pt-4 text-right font-medium">{money(Number(l.quantity || 0) * Number(l.unit_price || 0))}</td>
                    <td className="py-2 pl-1">
                      <Button type="button" size="icon" variant="ghost" title="Remove line" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [newLine()]))}>
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setLines((ls) => [...ls, newLine()])}>
              <Plus className="h-4 w-4" /> Add line
            </Button>
          </div>

          {/* Notes + totals */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Notes to customer</Label>
              <Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Shown on the invoice, e.g. thank-you note or payment instructions" />
            </div>
            <div className="space-y-2 text-sm lg:ml-auto lg:w-80">
              <Row label={`Subtotal${taxMode === "inclusive" ? " (excl. GST)" : ""}`} value={money(totals.subtotal)} />
              <Row label={`GST 15%${taxMode === "inclusive" ? " (included)" : ""}`} value={money(totals.gst)} />
              <Row label="Total" value={money(totals.total)} strong />
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Amount paid ($)</span>
                <Input type="number" min="0" step="0.01" className="w-32 text-right" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} />
              </div>
              <div className="flex items-center justify-between border-t pt-2 text-base font-bold">
                <span>Balance due</span>
                <span>{money(totals.balance)}</span>
              </div>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between", strong && "border-t pt-2 font-semibold")}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span>{value}</span>
    </div>
  );
}

const STATUS_STYLE: Record<Invoice["display_status"], string> = {
  draft: "bg-slate-100 text-slate-700",
  sent: "bg-amber-100 text-amber-900",
  paid: "bg-teal-100 text-teal-900",
  void: "bg-red-50 text-red-700 line-through",
  overdue: "bg-red-100 text-red-800",
};
const STATUS_LABEL: Record<Invoice["display_status"], string> = {
  draft: "Draft", sent: "Awaiting payment", paid: "Paid", void: "Void", overdue: "Overdue",
};

export function InvoiceStatusBadge({ status }: { status: Invoice["display_status"] }) {
  return <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_STYLE[status])}>{STATUS_LABEL[status]}</span>;
}
