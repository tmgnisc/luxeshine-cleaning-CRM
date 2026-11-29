"use client";

import { BookingStatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useCurrency } from "@/hooks/use-settings";
import { apiGet, apiSend } from "@/lib/api";
import { formatDate, formatDateTime, formatTime } from "@/lib/format";
import type { Booking, Invoice } from "@/lib/types";
import { ArrowRightLeft, FileText } from "lucide-react";
import { QuoteTag } from "@/components/admin/booking-month-calendar";
import { NotesEditor, saveJobNotes } from "@/components/admin/notes-editor";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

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
            <Row label="Customer" value={booking.customer?.name} sub={booking.customer?.phone} />
            <Row
              label={booking.services && booking.services.length > 1 ? "Services" : "Service"}
              value={booking.services && booking.services.length > 0 ? booking.services.map((s) => s.name).join(", ") : booking.service?.name}
            />
            <Row
              label={booking.cleaners && booking.cleaners.length > 1 ? "Cleaners" : "Cleaner"}
              value={booking.cleaners && booking.cleaners.length > 0 ? booking.cleaners.map((c) => c.name).join(", ") : (booking.cleaner?.name ?? "Unassigned")}
            />
            <Row
              label="Address"
              value={booking.address_snapshot
                ? [booking.address_snapshot.line1, booking.address_snapshot.line2, booking.address_snapshot.area, booking.address_snapshot.city].filter(Boolean).join(", ")
                : "—"}
            />
            <Row label="Duration" value={`${booking.duration_hours} h`} />
            <Row
              label="Total"
              value={`${currency(booking.total_price)}${booking.price_overridden ? " (overridden)" : ""}`}
            />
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
    </Sheet>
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
