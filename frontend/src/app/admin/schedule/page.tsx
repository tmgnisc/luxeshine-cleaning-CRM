"use client";

import { BookingDetailSheet } from "@/components/admin/booking-detail-sheet";
import { BookingFormDialog } from "@/components/admin/booking-form-dialog";
import { BookingMonthCalendar, DayBookingRow, monthGridRange } from "@/components/admin/booking-month-calendar";
import { NotesEditor, saveStayNotes } from "@/components/admin/notes-editor";
import { MultiCalendar, shortLabel, type BookingPrefill } from "@/components/admin/multi-calendar";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CalendarEvent, ScheduleDay } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { CalendarPlus, ChevronLeft, ChevronRight, Home, LogIn, LogOut, MapPin } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

export default function AdminSchedulePage() {
  const qc = useQueryClient();
  const [view, setView] = useState<"single" | "multi">("single");
  const [cursor, setCursor] = useState(new Date());
  const [selected, setSelected] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [prefill, setPrefill] = useState<BookingPrefill>({});
  const [showCreate, setShowCreate] = useState(false);
  // Multi view renders a continuous timeline around this anchor (3 months back, 6 ahead).
  const [anchor, setAnchor] = useState(new Date());
  const [visibleMonth, setVisibleMonth] = useState(new Date());
  const multiStart = startOfMonth(addMonths(anchor, -3));
  const multiEnd = endOfMonth(addMonths(anchor, 6));

  const { start: gridStart, end: gridEnd } = monthGridRange(cursor);

  // Re-anchor the multi timeline when navigating beyond what's loaded.
  useEffect(() => {
    if (cursor < addMonths(multiStart, 1) || cursor > addMonths(multiEnd, -1)) setAnchor(cursor);
    setVisibleMonth(cursor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor]);

  const fetchFrom = format(view === "multi" ? multiStart : gridStart, "yyyy-MM-dd");
  const fetchTo = format(view === "multi" ? multiEnd : gridEnd, "yyyy-MM-dd");
  const { data } = useQuery({
    queryKey: ["admin", "schedule", fetchFrom, fetchTo],
    queryFn: () => apiGet<ScheduleDay[]>("admin/schedule", { params: { from: fetchFrom, to: fetchTo } }),
  });

  const byDate = useMemo(() => {
    const map = new Map<string, ScheduleDay["bookings"]>();
    data?.forEach((d) => map.set(d.date, d.bookings));
    return map;
  }, [data]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    data?.forEach((d) => { if (d.events?.length) map.set(d.date, d.events); });
    return map;
  }, [data]);

  const selectedBookings = selected ? byDate.get(selected) ?? [] : [];
  const selectedEvents = selected ? eventsByDate.get(selected) ?? [] : [];

  const reschedule = useMutation({
    mutationFn: ({ id, date }: { id: number; date: string }) =>
      apiSend("patch", `admin/bookings/${id}`, { scheduled_date: date }),
    onSuccess: (_res, vars) => {
      toast.success(`Job moved to ${formatDate(vars.date, "d MMM yyyy")}.`);
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "booking"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not move this job."),
  });

  const openCreate = (p: BookingPrefill = {}) => { setPrefill(p); setShowCreate(true); };
  const bookForEvent = (ev: CalendarEvent) => {
    const where = ev.location ?? ev.feed_location;
    openCreate({
      date: (ev.ends_on ?? ev.starts_on ?? selected) as string,
      notes: `Turnover clean at ${ev.feed_name ?? "property"}${where ? ` — ${where}` : ""} after checkout (${shortLabel(ev)}).`,
      customerId: ev.feed_customer_id ?? null,
      jobNotes: ev.notes ?? null,
      eventId: ev.id,
      fixedRate: ev.feed_fixed_rate ?? null,
      context: {
        property: ev.feed_name ?? "Property",
        location: where,
        guest: shortLabel(ev),
        checkIn: ev.starts_on,
        checkOut: ev.ends_on,
      },
    });
  };


  return (
    <div className="space-y-5">
      <PageHeader
        title="Airbnb"
        subtitle={format(view === "multi" ? visibleMonth : cursor, "MMMM yyyy")}
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setView("multi")}
                className={cn("rounded-md px-4 py-2 text-sm font-medium transition sm:px-3 sm:py-1", view === "multi" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
              >
                Multi
              </button>
              <button
                type="button"
                onClick={() => setView("single")}
                className={cn("rounded-md px-4 py-2 text-sm font-medium transition sm:px-3 sm:py-1", view === "single" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
              >
                Single
              </button>
            </div>
            <Button variant="outline" size="icon" onClick={() => setCursor(addMonths(cursor, -1))}><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="outline" size="sm" onClick={() => setCursor(new Date())}>Today</Button>
            <Button variant="outline" size="icon" onClick={() => setCursor(addMonths(cursor, 1))}><ChevronRight className="h-4 w-4" /></Button>
            <Button className="w-full sm:w-auto" onClick={() => openCreate()}><CalendarPlus className="h-4 w-4" /> New booking</Button>
          </div>
        }
      />

      {view === "multi" ? (
        <MultiCalendar
          rangeStart={multiStart}
          rangeEnd={multiEnd}
          cursor={cursor}
          jobsByDate={byDate}
          onDayClick={setSelected}
          onBook={openCreate}
          onReschedule={(id, date) => reschedule.mutate({ id, date })}
          onVisibleMonthChange={setVisibleMonth}
        />
      ) : (
        <>
      <BookingMonthCalendar
        cursor={cursor}
        byDate={byDate}
        eventsByDate={eventsByDate}
        onBookingClick={setDetailId}
        onCreate={(date) => openCreate({ date })}
        onReschedule={(id, date) => reschedule.mutate({ id, date })}
        onDayClick={setSelected}
        time24
      />

        </>
      )}

      <Sheet open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader><SheetTitle>{selected ? formatDate(selected, "EEEE, d MMM yyyy") : ""}</SheetTitle></SheetHeader>
          <div className="space-y-2 py-4">
            <Button className="h-11 w-full" onClick={() => { if (selected) openCreate({ date: selected }); setSelected(null); }}>
              <CalendarPlus className="h-4 w-4" /> Create a booking on this day
            </Button>

            {selectedEvents.length > 0 ? (
              <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">External reservations</p>
                {selectedEvents.map((ev) => (
                  <div key={ev.id} className="flex items-start gap-2 rounded-lg bg-white/70 p-2 text-sm">
                    <Home className="mt-0.5 h-4 w-4 shrink-0 text-violet-500" />
                    <div className="min-w-0 flex-1">
                      <span className="font-medium">{ev.feed_name ?? "Calendar"}</span>
                      {ev.is_checkout ? <span className="ml-1 text-rose-600">· checkout (turnover clean)</span> : ev.is_checkin ? <span className="ml-1 text-violet-600">· check-in</span> : null}
                      <span className="block text-xs text-muted-foreground">{ev.summary ?? "Reserved"}</span>
                      {ev.location ?? ev.feed_location ? (
                        <span className="mt-0.5 flex items-center gap-1 text-xs text-violet-700">
                          <MapPin className="h-3 w-3 shrink-0" />{ev.location ?? ev.feed_location}
                        </span>
                      ) : null}
                      <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs">
                        <span className="flex items-center gap-1 text-emerald-700"><LogIn className="h-3 w-3" />In {ev.starts_on ? formatDate(ev.starts_on, "EEE d MMM") : "—"}</span>
                        <span className="flex items-center gap-1 text-rose-700"><LogOut className="h-3 w-3" />Out {ev.ends_on ? formatDate(ev.ends_on, "EEE d MMM") : "—"}</span>
                      </div>
                      <div className="mt-2">
                        <NotesEditor
                          label="Notes for this job"
                          value={ev.notes}
                          placeholder="e.g. Extra linen, late checkout…"
                          save={saveStayNotes(ev.id)}
                          invalidate={[["admin", "schedule"], ["admin", "calendars"]]}
                        />
                      </div>
                      {ev.status !== "blocked" ? (
                        <Button size="sm" className="mt-2 w-full" onClick={() => { setSelected(null); bookForEvent(ev); }}>
                          <CalendarPlus className="h-3.5 w-3.5" /> Create booking for this job
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {selectedBookings.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No jobs scheduled.</p>
            ) : (
              selectedBookings.slice().sort((a, b) => a.start_time.localeCompare(b.start_time)).map((b) => (
                <DayBookingRow key={b.id} booking={b} time24 onClick={() => { setDetailId(b.id); setSelected(null); }} />
              ))
            )}
          </div>
        </SheetContent>
      </Sheet>

      <BookingFormDialog
        open={showCreate}
        onOpenChange={setShowCreate}
        initialDate={prefill.date}
        initialNotes={prefill.notes}
        initialCustomerId={prefill.customerId}
        jobContext={prefill.context}
        initialJobNotes={prefill.jobNotes}
        calendarEventId={prefill.eventId}
        initialFixedRate={prefill.fixedRate}
      />
      <BookingDetailSheet bookingId={detailId} open={detailId !== null} onOpenChange={(o) => !o && setDetailId(null)} />
    </div>
  );
}
