"use client";

import { BookingStatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrency } from "@/hooks/use-settings";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { formatDate, formatDateTime, formatTime } from "@/lib/format";
import { BOOKING_STATUS, NEXT_STATUSES } from "@/lib/status";
import type { Booking, BookingStatus, Invoice, PriceType } from "@/lib/types";
import { ArrowRightLeft, CalendarClock, Check, FileText, UserPlus, X } from "lucide-react";
import { AssignCleanerDialog } from "@/components/admin/assign-cleaner-dialog";
import { QuoteTag } from "@/components/admin/booking-month-calendar";
import { NotesEditor, saveJobNotes } from "@/components/admin/notes-editor";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

const PRICE_TYPE_LABEL: Record<PriceType, string> = {
  hourly: "",
  fixed: " (fixed)",
  estimate: " (estimated)",
  tbd: "",
};

export function BookingDetailSheet({
  bookingId,
  open,
  onOpenChange,
}: {
  bookingId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const currency = useCurrency();
  const [assignOpen, setAssignOpen] = useState(false);

  const { data: booking } = useQuery({
    queryKey: ["admin", "booking", bookingId],
    queryFn: () => apiGet<Booking>(`admin/bookings/${bookingId}`),
    enabled: open && !!bookingId,
  });

  const paid = useMutation({
    mutationFn: () => apiSend("patch", `admin/bookings/${bookingId}/paid`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "booking", bookingId] });
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      toast.success("Payment status updated.");
    },
  });

  const changeType = useMutation({
    mutationFn: (type: "work" | "quote") => apiSend("patch", `admin/bookings/${bookingId}`, { booking_type: type }),
    onSuccess: (_r, type) => {
      toast.success(type === "work" ? "Converted to a work job and priced from its services." : "Marked as a quote visit.");
      qc.invalidateQueries({ queryKey: ["admin", "booking", bookingId] });
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
    },
    onError: () => toast.error("Could not change the booking type."),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["admin", "booking", bookingId] });
    qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
    qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
  };

  const changeStatus = useMutation({
    mutationFn: (next: BookingStatus) =>
      apiSend("patch", `admin/bookings/${bookingId}/status`, {
        status: next,
        cancellation_reason: next === "cancelled" ? "Cancelled by admin" : undefined,
      }),
    onSuccess: () => {
      toast.success("Status updated.");
      invalidate();
      qc.invalidateQueries({ queryKey: ["admin", "status-counts"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Transition not allowed."),
  });

  const resolveReschedule = useMutation({
    mutationFn: (action: "approve" | "reject") => apiSend("patch", `admin/bookings/${bookingId}/reschedule/${action}`),
    onSuccess: (_r, action) => { toast.success(action === "approve" ? "Reschedule approved." : "Reschedule declined."); invalidate(); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not update the request."),
  });

  const setPrice = useMutation({
    mutationFn: (amount: number) => apiSend("patch", `admin/bookings/${bookingId}`, { total_price: amount }),
    onSuccess: () => { toast.success("Final price saved."); invalidate(); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not save the price."),
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            {booking?.reference ?? "Booking"}
            {booking ? <BookingStatusBadge status={booking.status} /> : null}
            {booking?.booking_type === "quote" ? <QuoteTag /> : null}
          </SheetTitle>
          <SheetDescription>
            {booking ? `${formatDate(booking.scheduled_date)} · ${formatTime(booking.start_time)}–${formatTime(booking.end_time)}` : ""}
          </SheetDescription>
        </SheetHeader>

        {booking ? (
          <div className="space-y-5 py-4 text-sm">
            <div className={booking.booking_type === "quote" ? "flex items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2" : "flex items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2"}>
              <span>
                <span className="block text-xs text-muted-foreground">Booking type</span>
                <span className="font-medium">{booking.booking_type === "quote" ? "Quote visit (site inspection)" : "Work (cleaning job)"}</span>
              </span>
              <Button size="sm" variant="outline" disabled={changeType.isPending} onClick={() => changeType.mutate(booking.booking_type === "quote" ? "work" : "quote")}>
                <ArrowRightLeft className="h-3.5 w-3.5" />
                {booking.booking_type === "quote" ? "Convert to work job" : "Mark as quote visit"}
              </Button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2">
              <span>
                <span className="block text-xs text-muted-foreground">Job status</span>
                <span className="font-medium">{BOOKING_STATUS[booking.status].label}</span>
              </span>
              <StatusSelect status={booking.status} pending={changeStatus.isPending} onChange={(next) => changeStatus.mutate(next)} />
            </div>
            <Row label="Customer" value={booking.customer?.name} sub={booking.customer?.phone} />
            <Row
              label={booking.services && booking.services.length > 1 ? "Services" : "Service"}
              value={booking.services && booking.services.length > 0 ? booking.services.map((s) => s.name).join(", ") : booking.service?.name}
            />
            <div className="flex items-start justify-between gap-4">
              <span className="text-muted-foreground">{booking.cleaners && booking.cleaners.length > 1 ? "Cleaners" : "Cleaner"}</span>
              <div className="flex items-center gap-2 text-right">
                <span className="font-medium">
                  {booking.cleaners && booking.cleaners.length > 0 ? booking.cleaners.map((c) => c.name).join(", ") : (booking.cleaner?.name ?? "Unassigned")}
                </span>
                <Button size="sm" variant="outline" onClick={() => setAssignOpen(true)}>
                  <UserPlus className="h-3.5 w-3.5" />
                  {booking.cleaners?.length || booking.cleaner ? "Change" : "Assign"}
                </Button>
              </div>
            </div>
            <Row
              label="Address"
              value={booking.address_snapshot
                ? [booking.address_snapshot.line1, booking.address_snapshot.line2, booking.address_snapshot.area, booking.address_snapshot.city].filter(Boolean).join(", ")
                : "—"}
            />
            {booking.reschedule_status === "pending" ? (
              <div className="space-y-2 rounded-xl border border-amber-300/60 bg-amber-50 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-amber-900 dark:text-amber-200"><CalendarClock className="h-4 w-4" />Reschedule requested</p>
                <p className="text-sm text-amber-900/90 dark:text-amber-200/90">
                  Customer wants {booking.reschedule_date ? formatDate(booking.reschedule_date) : ""}
                  {booking.reschedule_start_time ? ` at ${formatTime(booking.reschedule_start_time)}` : ""}
                  {booking.reschedule_reason ? ` — “${booking.reschedule_reason}”` : ""}.
                </p>
                <div className="flex gap-2">
                  <Button size="sm" disabled={resolveReschedule.isPending} onClick={() => resolveReschedule.mutate("approve")}><Check className="h-3.5 w-3.5" /> Approve</Button>
                  <Button size="sm" variant="outline" disabled={resolveReschedule.isPending} onClick={() => resolveReschedule.mutate("reject")}><X className="h-3.5 w-3.5" /> Decline</Button>
                </div>
              </div>
            ) : null}
            <Row label="Duration" value={`${booking.duration_hours} h`} />
            <Row
              label="Total"
              value={booking.price_type === "tbd" && booking.total_price === 0
                ? "To be set on completion"
                : `${currency(booking.total_price)}${PRICE_TYPE_LABEL[booking.price_type ?? "hourly"]}${booking.price_overridden && booking.price_type === "hourly" ? " (overridden)" : ""}`}
            />
            {booking.price_type === "tbd" ? (
              <FinalPriceEditor current={booking.total_price} pending={setPrice.isPending} onSave={(amt) => setPrice.mutate(amt)} currency={currency} />
            ) : null}
            <div className="flex items-center justify-between rounded-xl bg-muted/50 px-3 py-2">
              <span className="text-muted-foreground">Payment</span>
              <Button size="sm" variant={booking.is_paid ? "default" : "outline"} onClick={() => paid.mutate()}>
                {booking.is_paid ? "Paid" : "Mark paid"}
              </Button>
            </div>
            <BookingInvoices bookingId={booking.id} />

            <NotesEditor
              label="Job notes (staff only)"
              value={booking.internal_notes}
              placeholder="Instructions for the team, what was agreed, supplies to bring…"
              save={saveJobNotes(booking.id)}
              invalidate={[["admin", "booking", booking.id], ["admin", "bookings"], ["admin", "schedule"]]}
            />

            {booking.customer_notes ? (
              <div>
                <p className="mb-1 font-medium">Customer notes</p>
                <p className="rounded-xl bg-muted/40 p-3 text-muted-foreground">{booking.customer_notes}</p>
              </div>
            ) : null}

            <div>
              <p className="mb-2 font-medium">Status timeline</p>
              <ol className="space-y-2 border-l-2 border-border pl-4">
                {booking.status_history?.map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute -left-[22px] top-1 h-2.5 w-2.5 rounded-full bg-primary" />
                    <p className="text-sm">
                      {h.from_status ? `${h.from_status} → ` : ""}
                      <span className="font-medium">{h.to_status}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(h.created_at)} {h.changed_by ? `· ${h.changed_by}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        ) : null}
      </SheetContent>
      <AssignCleanerDialog booking={booking ?? null} open={assignOpen} onOpenChange={setAssignOpen} />
    </Sheet>
  );
}

function StatusSelect({ status, pending, onChange }: { status: BookingStatus; pending: boolean; onChange: (next: BookingStatus) => void }) {
  const options = NEXT_STATUSES[status];
  if (options.length === 0) {
    return null;
  }
  return (
    <Select value={status} disabled={pending} onValueChange={(v) => onChange(v as BookingStatus)}>
      <SelectTrigger className="h-8 w-[150px]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={status} disabled>{BOOKING_STATUS[status].label}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>{BOOKING_STATUS[o].label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function FinalPriceEditor({ current, pending, onSave, currency }: { current: number; pending: boolean; onSave: (amount: number) => void; currency: (n: number) => string }) {
  const [amount, setAmount] = useState(current > 0 ? String(current) : "");
  return (
    <div className="space-y-1.5 rounded-xl border border-dashed px-3 py-2">
      <p className="text-xs font-medium text-muted-foreground">Price on completion — set the agreed amount</p>
      <div className="flex items-center gap-2">
        <Input type="number" step="0.01" min="0" className="max-w-[160px]" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        <Button size="sm" disabled={pending || amount === ""} onClick={() => onSave(Number(amount))}>Save price</Button>
        {current > 0 ? <span className="text-xs text-muted-foreground">now {currency(current)}</span> : null}
      </div>
    </div>
  );
}

function Row({ label, value, sub }: { label: string; value?: string | null; sub?: string | null }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">
        {value ?? "—"}
        {sub ? <span className="block text-xs font-normal text-muted-foreground">{sub}</span> : null}
      </span>
    </div>
  );
}

/** Invoices raised for this job, plus a shortcut to raise one. */
function BookingInvoices({ bookingId }: { bookingId: number }) {
  const { data } = useQuery({
    queryKey: ["admin", "invoices", { booking_id: bookingId }],
    queryFn: () => apiGet<Invoice[]>("admin/invoices", { params: { booking_id: bookingId, per_page: 10 } }),
  });
  return (
    <div className="space-y-2 rounded-xl bg-muted/50 px-3 py-2">
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground">Invoice</span>
        <Button asChild size="sm" variant="outline">
          <Link href={`/admin/invoices/new?booking=${bookingId}`}><FileText className="h-3.5 w-3.5" /> Create invoice</Link>
        </Button>
      </div>
      {data?.length ? (
        <div className="flex flex-wrap gap-2">
          {data.map((inv) => (
            <Link key={inv.id} href={`/admin/invoices/${inv.id}`} className="rounded-md border bg-background px-2 py-1 text-xs font-medium hover:bg-muted">
              #{inv.number} · ${inv.total.toFixed(2)}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
