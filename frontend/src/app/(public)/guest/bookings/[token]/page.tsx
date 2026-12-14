"use client";

import { StarRating } from "@/components/shared/star-rating";
import { BookingStatusBadge } from "@/components/shared/status-badge";
import { LoadingCards } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCurrency } from "@/hooks/use-settings";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { formatDate, formatDateTime, formatTime } from "@/lib/format";
import type { AvailabilitySlot, Booking } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { use, useState } from "react";
import { toast } from "sonner";

/**
 * Self-service page a guest reaches from the link in their booking emails. It is
 * authenticated only by the unguessable token in the URL — no account required.
 */
export default function GuestBookingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const qc = useQueryClient();
  const currency = useCurrency();
  const [showReschedule, setShowReschedule] = useState(false);
  const [showCancel, setShowCancel] = useState(false);

  const { data: b, isLoading, isError } = useQuery({
    queryKey: ["guest", "booking", token],
    queryFn: () => apiGet<Booking>(`public/guest-bookings/${token}`),
    retry: false,
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["guest", "booking", token] });

  if (isLoading) return <div className="mx-auto max-w-3xl px-4 py-10"><LoadingCards count={1} /></div>;

  if (isError || !b) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <h1 className="text-2xl font-semibold">Booking not found</h1>
        <p className="mt-2 text-muted-foreground">This link may have expired or is no longer valid. Please check your confirmation email or get in touch with us.</p>
        <Button asChild className="mt-6"><Link href="/">Back home</Link></Button>
      </div>
    );
  }

  const reschedulePending = b.reschedule_status === "pending";
  const canModify = (b.status === "pending" || b.status === "confirmed") && !reschedulePending;

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">{b.service?.name ?? "Your booking"}</h1>
            <BookingStatusBadge status={b.status} />
          </div>
          <p className="text-sm text-muted-foreground">{b.reference} · {formatDate(b.scheduled_date)} at {formatTime(b.start_time)}</p>
        </div>
        {canModify ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setShowReschedule(true)}>Reschedule</Button>
            <Button variant="outline" className="text-destructive" onClick={() => setShowCancel(true)}>Cancel</Button>
          </div>
        ) : null}
      </div>

      {reschedulePending ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300/60 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <CalendarClock className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-medium">Reschedule awaiting approval</p>
            <p className="mt-0.5">
              You asked to move this booking to {b.reschedule_date ? formatDate(b.reschedule_date) : ""}
              {b.reschedule_start_time ? ` at ${formatTime(b.reschedule_start_time)}` : ""}. We&apos;ll confirm it shortly — your current time stays until then.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="rounded-2xl lg:col-span-2">
          <CardHeader><CardTitle className="text-base">Booking details</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Row label="Date" value={`${formatDate(b.scheduled_date)} at ${formatTime(b.start_time)}`} />
            <Row label="Cleaner" value={b.cleaner?.name ?? "To be assigned"} />
            <Row label="Address" value={b.address_snapshot ? [b.address_snapshot.line1, b.address_snapshot.suburb ?? b.address_snapshot.area, b.address_snapshot.city, b.address_snapshot.postal_code].filter(Boolean).join(", ") : "—"} />
            <Row label="Total" value={b.price_type === "tbd" ? "To be confirmed on completion" : `${currency(b.total_price)}${b.price_type === "estimate" ? " (estimated)" : ""}`} />
            <Row label="Payment" value={b.is_paid ? "Paid" : "Payable on completion"} />
            {b.customer_notes ? <Row label="Your notes" value={b.customer_notes} /> : null}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">Status timeline</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-3 border-l-2 border-border pl-4 text-sm">
              {b.status_history?.map((h) => (
                <li key={h.id} className="relative">
                  <span className="absolute -left-[22px] top-1 h-2.5 w-2.5 rounded-full bg-primary" />
                  <p className="font-medium capitalize">{h.to_status.replace("_", " ")}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(h.created_at)}</p>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>

      {b.cleaner ? <CleanerCard cleaner={b.cleaner} /> : null}

      <RescheduleDialog booking={b} token={token} open={showReschedule} onOpenChange={setShowReschedule} onDone={invalidate} />
      <CancelDialog token={token} open={showCancel} onOpenChange={setShowCancel} onDone={invalidate} />
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string }) {
  return <div className="flex justify-between gap-4"><span className="text-muted-foreground">{label}</span><span className="text-right font-medium">{value ?? "—"}</span></div>;
}

function CleanerCard({ cleaner }: { cleaner: NonNullable<Booking["cleaner"]> }) {
  const reviews = (cleaner.reviews ?? []).filter(Boolean);
  return (
    <Card className="rounded-2xl">
      <CardHeader><CardTitle className="text-base">Your cleaner</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-base font-semibold text-primary">
            {(cleaner.name ?? "?").slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="font-semibold">{cleaner.name}</p>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <StarRating value={Math.round(cleaner.rating_avg ?? 0)} size={16} />
              <span>{(cleaner.rating_avg ?? 0).toFixed(1)} ({cleaner.rating_count ?? 0})</span>
              {cleaner.completed_jobs_count ? <span>· {cleaner.completed_jobs_count} jobs</span> : null}
            </div>
          </div>
        </div>
        {cleaner.bio ? <p className="text-sm text-muted-foreground">{cleaner.bio}</p> : null}
        {reviews.length ? (
          <div className="space-y-3 border-t pt-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Recent reviews</p>
            {reviews.map((r) => (
              <div key={r.id} className="text-sm">
                <div className="flex items-center gap-2"><StarRating value={r.rating} size={14} /><span className="text-xs text-muted-foreground">{r.author ?? "Customer"}</span></div>
                <p className="mt-0.5 text-muted-foreground">{r.comment}</p>
              </div>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function RescheduleDialog({ booking, token, open, onOpenChange, onDone }: { booking: Booking; token: string; open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [date, setDate] = useState(booking.scheduled_date);
  const [time, setTime] = useState(booking.start_time);
  const [reason, setReason] = useState("");
  const availability = useQuery({
    queryKey: ["public", "availability", booking.service_id, date, booking.duration_hours],
    queryFn: () => apiGet<{ slots: AvailabilitySlot[] }>("public/availability", { params: { service_id: booking.service_id, date, duration: booking.duration_hours } }),
    enabled: open && !!date,
  });
  const submit = useMutation({
    mutationFn: () => apiSend("put", `public/guest-bookings/${token}/reschedule`, { scheduled_date: date, start_time: time, duration_hours: booking.duration_hours, reason: reason || undefined }),
    onSuccess: () => { toast.success("Reschedule request submitted — we'll confirm it shortly."); onDone(); onOpenChange(false); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not request reschedule."),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Request a new time</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Pick a preferred slot. Your request is sent to our team and confirmed once approved.</p>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Date</Label><Input type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => { setDate(e.target.value); setTime(""); }} /></div>
          <div>
            <Label>Time</Label>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {availability.data?.slots.map((s) => (
                <button key={s.start_time} onClick={() => setTime(s.start_time)}
                  className={`rounded-lg border py-2 text-sm ${time === s.start_time ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
                  {formatTime(s.start_time)}
                </button>
              ))}
            </div>
            {availability.data && availability.data.slots.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No slots on this day.</p> : null}
          </div>
          <div className="space-y-1.5"><Label>Reason (optional)</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why do you need to move it?" /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => submit.mutate()} disabled={submit.isPending || !date || !time}>Send request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CancelDialog({ token, open, onOpenChange, onDone }: { token: string; open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const submit = useMutation({
    mutationFn: () => apiSend("post", `public/guest-bookings/${token}/cancel`, { reason }),
    onSuccess: () => { toast.success("Booking cancelled."); onDone(); onOpenChange(false); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not cancel."),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Cancel booking</DialogTitle></DialogHeader>
        <div className="space-y-2">
          <Label>Reason (optional)</Label>
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Let us know why…" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Keep booking</Button>
          <Button className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => submit.mutate()} disabled={submit.isPending}>Cancel booking</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
