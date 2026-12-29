"use client";

import { BookingStatusBadge } from "@/components/shared/status-badge";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrency } from "@/hooks/use-settings";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { formatDate, formatDateTime, formatTime } from "@/lib/format";
import { BOOKING_STATUS, NEXT_STATUSES } from "@/lib/status";
import type { Booking, BookingStatus, Customer, Invoice, JobPhoto, PriceType } from "@/lib/types";
import { ArrowRightLeft, Copy, FileText, Loader2, Mail, MapPin, Minus, Pencil, Phone, Plus, UserPlus } from "lucide-react";
import { AssignCleanerDialog } from "@/components/admin/assign-cleaner-dialog";
import { BookingDuplicateDialog } from "@/components/admin/booking-duplicate-dialog";
import { BookingFormDialog } from "@/components/admin/booking-form-dialog";
import { CustomerFormDialog } from "@/components/admin/customer-form-dialog";
import { RescheduleResolveBox } from "@/components/admin/reschedule-resolve";
import { StaffDetailSheet } from "@/components/admin/staff-detail-sheet";
import { QuoteTag } from "@/components/admin/booking-month-calendar";
import { NotesEditor, saveJobNotes } from "@/components/admin/notes-editor";
import Link from "next/link";
import Image from "next/image";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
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
  const [editOpen, setEditOpen] = useState(false);
  const [editCustomerOpen, setEditCustomerOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [staffId, setStaffId] = useState<number | null>(null);

  const { data: booking, isPending, isError, error, refetch } = useQuery({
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
    mutationFn: ({ action, note }: { action: "approve" | "reject"; note?: string }) =>
      apiSend("patch", `admin/bookings/${bookingId}/reschedule/${action}`, action === "approve" ? { note: note || undefined } : { reason: note || undefined }),
    onSuccess: (_r, { action }) => { toast.success(action === "approve" ? "Reschedule approved." : "Reschedule declined."); invalidate(); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not update the request."),
  });

  const setPrice = useMutation({
    mutationFn: (amount: number) => apiSend("patch", `admin/bookings/${bookingId}`, { total_price: amount }),
    onSuccess: () => { toast.success("Price saved."); invalidate(); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not save the price."),
  });

  const setDuration = useMutation({
    mutationFn: (hours: number) => apiSend("patch", `admin/bookings/${bookingId}`, { duration_hours: hours }),
    onSuccess: () => { toast.success("Job duration updated."); invalidate(); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not update the duration."),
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

        {!booking && isPending ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading booking…
          </div>
        ) : null}

        {!booking && isError ? (
          <div className="space-y-3 py-16 text-center text-sm">
            <p className="font-medium text-foreground">Couldn&apos;t load this booking.</p>
            <p className="text-muted-foreground">
              {error instanceof ApiError ? error.message : "Something went wrong fetching the details."}
            </p>
            <Button size="sm" variant="outline" onClick={() => refetch()}>Try again</Button>
          </div>
        ) : null}

        {booking ? (
          <div className="space-y-5 py-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
                <Pencil className="h-3.5 w-3.5" /> Edit booking
              </Button>
            </div>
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
            <div className="space-y-2 rounded-xl border px-3 py-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Customer</p>
                  <p className="font-medium">{booking.customer?.name ?? "—"}</p>
                </div>
                {booking.customer?.id ? (
                  <Button size="sm" variant="outline" onClick={() => setEditCustomerOpen(true)}>
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Button>
                ) : null}
              </div>
              <div className="space-y-1 text-sm">
                {booking.customer?.phone ? (
                  <a href={`tel:${booking.customer.phone}`} className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
                    <Phone className="h-3.5 w-3.5 shrink-0" />{booking.customer.phone}
                  </a>
                ) : null}
                {booking.customer?.email ? (
                  <a href={`mailto:${booking.customer.email}`} className="flex items-center gap-2 break-all text-muted-foreground hover:text-foreground">
                    <Mail className="h-3.5 w-3.5 shrink-0" />{booking.customer.email}
                  </a>
                ) : null}
                {booking.address_snapshot ? (
                  <p className="flex items-start gap-2 text-muted-foreground">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {[booking.address_snapshot.line1, booking.address_snapshot.line2, booking.address_snapshot.suburb ?? booking.address_snapshot.area, booking.address_snapshot.city, booking.address_snapshot.postal_code].filter(Boolean).join(", ") || "—"}
                  </p>
                ) : null}
              </div>
            </div>
            <Row
              label={booking.services && booking.services.length > 1 ? "Services" : "Service"}
              value={booking.services && booking.services.length > 0 ? booking.services.map((s) => s.name).join(", ") : booking.service?.name}
            />
            <div className="flex items-start justify-between gap-4">
              <span className="text-muted-foreground">{booking.cleaners && booking.cleaners.length > 1 ? "Cleaners" : "Cleaner"}</span>
              <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-right">
                {(() => {
                  const assigned = booking.cleaners && booking.cleaners.length > 0
                    ? booking.cleaners.map((c) => ({ id: c.id, name: c.name, avatar_url: c.avatar_url }))
                    : booking.cleaner?.id
                      ? [{ id: booking.cleaner.id, name: booking.cleaner.name ?? "—", avatar_url: booking.cleaner.avatar_url }]
                      : [];
                  if (assigned.length === 0) return <span className="font-medium">Unassigned</span>;
                  return assigned.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setStaffId(c.id)}
                      title="View staff details"
                      className="flex items-center gap-1.5 rounded-full border bg-muted/40 py-0.5 pl-0.5 pr-2 font-medium text-primary transition-colors hover:bg-muted"
                    >
                      <PersonAvatar name={c.name} src={c.avatar_url} className="h-6 w-6 text-[10px]" />
                      <span>{c.name}</span>
                    </button>
                  ));
                })()}
                <Button size="sm" variant="outline" onClick={() => setAssignOpen(true)}>
                  <UserPlus className="h-3.5 w-3.5" />
                  {booking.cleaners?.length || booking.cleaner ? "Change" : "Assign"}
                </Button>
              </div>
            </div>
            {booking.reschedule_status === "pending" ? (
              <RescheduleResolveBox
                booking={booking}
                pending={resolveReschedule.isPending}
                onResolve={(action, note) => resolveReschedule.mutate({ action, note })}
              />
            ) : null}
            <DurationEditor
              hours={booking.duration_hours}
              startTime={booking.start_time}
              endTime={booking.end_time}
              pending={setDuration.isPending}
              onSave={(h) => setDuration.mutate(h)}
            />
            {booking.booking_type === "quote" ? (
              <Row label="Total" value="Quote visit — free" />
            ) : (
              <PriceEditor
                current={booking.total_price}
                priceType={booking.price_type ?? "hourly"}
                overridden={booking.price_overridden}
                pending={setPrice.isPending}
                onSave={(amt) => setPrice.mutate(amt)}
                currency={currency}
              />
            )}
            <div className="flex items-center justify-between rounded-xl bg-muted/50 px-3 py-2">
              <span className="text-muted-foreground">Payment</span>
              <Button size="sm" variant={booking.is_paid ? "default" : "outline"} onClick={() => paid.mutate()}>
                {booking.is_paid ? "Paid" : "Mark paid"}
              </Button>
            </div>
            <Button variant="outline" className="w-full" onClick={() => setDuplicateOpen(true)}>
              <Copy className="h-4 w-4" /> Duplicate this booking
            </Button>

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

            {booking.photos && booking.photos.length > 0 ? (
              <div className="space-y-3">
                <p className="font-medium">Job photos</p>
                <JobPhotoGallery title="Before" photos={booking.photos.filter((p) => p.type === "before")} />
                <JobPhotoGallery title="After" photos={booking.photos.filter((p) => p.type === "after")} />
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
      <StaffDetailSheet cleanerId={staffId} open={staffId !== null} onOpenChange={(o) => !o && setStaffId(null)} />
      <AssignCleanerDialog booking={booking ?? null} open={assignOpen} onOpenChange={setAssignOpen} />
      <BookingFormDialog open={editOpen} onOpenChange={setEditOpen} editBooking={booking ?? null} />
      {booking?.customer?.id ? (
        <CustomerFormDialog
          open={editCustomerOpen}
          onOpenChange={setEditCustomerOpen}
          customer={{ id: booking.customer.id, name: booking.customer.name } as unknown as Customer}
          onSaved={() => invalidate()}
        />
      ) : null}
      <BookingDuplicateDialog booking={booking ?? null} open={duplicateOpen} onOpenChange={setDuplicateOpen} />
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

/** Shows the booking total with an inline "Edit" that saves a hand-set price. */
function PriceEditor({ current, priceType, overridden, pending, onSave, currency }: { current: number; priceType: PriceType; overridden?: boolean; pending: boolean; onSave: (amount: number) => void; currency: (n: number) => string }) {
  const isTbd = priceType === "tbd";
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(current > 0 ? String(current) : "");

  // Keep the field in step with the latest saved figure while it is closed.
  useEffect(() => {
    if (!open) setAmount(current > 0 ? String(current) : "");
  }, [current, open]);

  const display = isTbd && current === 0
    ? "To be set on completion"
    : `${currency(current)}${PRICE_TYPE_LABEL[priceType]}${overridden && priceType === "hourly" ? " (overridden)" : ""}`;

  return (
    <div className="space-y-2 rounded-xl bg-muted/50 px-3 py-2">
      <div className="flex items-start justify-between gap-4">
        <span className="text-muted-foreground">Total</span>
        <div className="flex items-center gap-2 text-right">
          <span className="font-medium">{display}</span>
          <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)}>
            <Pencil className="h-3.5 w-3.5" /> {open ? "Close" : "Edit"}
          </Button>
        </div>
      </div>
      {open ? (
        <div className="flex items-center gap-2 border-t pt-2">
          <Input type="number" step="0.01" min="0" className="max-w-[160px]" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          <Button size="sm" disabled={pending || amount === ""} onClick={() => { onSave(Number(amount)); setOpen(false); }}>Save price</Button>
        </div>
      ) : null}
    </div>
  );
}

/** Adds `hours` to a "HH:mm" start time and returns a 24h "HH:mm" end time. */
function addHours(start: string, hours: number): string {
  const [h, m] = start.split(":").map(Number);
  if (Number.isNaN(h)) return "—";
  const total = h * 60 + (m || 0) + Math.round(hours * 60);
  const mins = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

/**
 * Stretch (or shorten) a job's working duration inline. Steps in 30-min
 * increments, shows the resulting end time live, and saves `duration_hours`
 * (the server recomputes the end time).
 */
function DurationEditor({ hours, startTime, endTime, pending, onSave }: { hours: number; startTime: string; endTime: string; pending: boolean; onSave: (hours: number) => void }) {
  const [draft, setDraft] = useState(hours);

  // Re-sync when a fresh booking loads or a save lands.
  useEffect(() => { setDraft(hours); }, [hours]);

  const clamp = (v: number) => Math.min(24, Math.max(0.5, Math.round(v * 2) / 2));
  const changed = draft !== hours;
  const previewEnd = startTime ? addHours(startTime, draft) : endTime;

  return (
    <div className="space-y-2 rounded-xl bg-muted/50 px-3 py-2">
      <div className="flex items-start justify-between gap-4">
        <span className="text-muted-foreground">Duration</span>
        <div className="flex items-center gap-1.5">
          <Button type="button" size="icon" variant="outline" className="h-8 w-8" disabled={pending || draft <= 0.5} onClick={() => setDraft((v) => clamp(v - 0.5))} title="Shorten by 30 min">
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <Input
            type="number"
            step="0.5"
            min="0.5"
            max="24"
            value={draft}
            onChange={(e) => setDraft(clamp(Number(e.target.value) || 0.5))}
            className="h-8 w-20 text-center tabular-nums"
          />
          <span className="text-sm text-muted-foreground">h</span>
          <Button type="button" size="icon" variant="outline" className="h-8 w-8" disabled={pending || draft >= 24} onClick={() => setDraft((v) => clamp(v + 0.5))} title="Stretch by 30 min">
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t pt-2">
        <span className="text-xs text-muted-foreground tabular-nums">
          {startTime ? `${formatTime(startTime)} – ${formatTime(previewEnd)}` : null}
        </span>
        {changed ? (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDraft(hours)}>Reset</Button>
            <Button size="sm" disabled={pending} onClick={() => onSave(draft)}>Save</Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function JobPhotoGallery({ title, photos }: { title: string; photos: JobPhoto[] }) {
  if (photos.length === 0) {
    return (
      <div className="text-xs text-muted-foreground">{title}: none</div>
    );
  }

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
      <div className="grid grid-cols-4 gap-2">
        {photos.map((photo) => (
          <a key={photo.id} href={photo.url} target="_blank" rel="noopener noreferrer" className="relative aspect-square overflow-hidden rounded-lg border bg-muted">
            <Image src={photo.url} alt={photo.original_name ?? title} fill sizes="100px" className="object-cover" unoptimized />
          </a>
        ))}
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
