"use client";

import type { BookingJobContext } from "@/components/admin/booking-form-dialog";
import { NotesEditor, saveStayNotes } from "@/components/admin/notes-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { apiGet, apiSend } from "@/lib/api";
import { formatDate, formatTime24 } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Booking, PropertyCalendar, PropertyReservation } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  differenceInCalendarDays, eachDayOfInterval, format, isSameDay, isSameMonth,
  isWeekend, parseISO, startOfMonth,
} from "date-fns";
import { Briefcase, CalendarCheck, CalendarPlus, GripVertical, Home, Info, LogIn, LogOut, MapPin, Moon, Plus, UserRound } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

/** Everything needed to open the booking form prefilled. */
export interface BookingPrefill {
  date?: string;
  notes?: string;
  customerId?: number | null;
  context?: BookingJobContext | null;
  jobNotes?: string | null;
  /** The Airbnb/iCal stay being converted into a job, if any. */
  eventId?: number | null;
  /** The feed's agreed flat turnover price, prefilled onto the new job. */
  fixedRate?: number | null;
}

type Selected = { property: PropertyCalendar; reservation: PropertyReservation } | null;

type PositionedBar = PropertyReservation & {
  left: number; width: number; lane: number; continuesLeft: boolean; continuesRight: boolean;
};

/** Small-screen sizing so the timeline stays usable (and tappable) on phones. */
function useSizes() {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return mobile
    ? { dayW: 52, nameW: 120, laneH: 36 }
    : { dayW: 68, nameW: 224, laneH: 38 };
}

/** "Jo Wichman (airbnbOfficial) - by Airbnb" → "Jo Wichman". Full text stays in the detail sheet. */
export function shortLabel(r: { status: PropertyReservation["status"]; summary: string | null }): string {
  if (r.status === "blocked") return "Blocked";
  const raw = (r.summary ?? "").trim();
  const cleaned = raw.replace(/\s*\(.*$/, "").replace(/\s+-\s+by\s+.*$/i, "").trim();
  return cleaned || "Reserved";
}

/**
 * Hotel-style layout: a stay is drawn from the middle of the check-in day to the
 * middle of the checkout day, so back-to-back guests share the turnover day in a
 * single lane instead of stacking into extra rows. Remaining overlaps get lanes.
 */
function layoutRow(events: PropertyReservation[], rangeStart: Date, dayCount: number, dayW: number) {
  const laneEnds: number[] = [];
  const bars: PositionedBar[] = [];
  const maxHalf = dayCount * 2;

  const sorted = [...events]
    .filter((e) => e.starts_on)
    .sort((a, b) => (a.starts_on ?? "").localeCompare(b.starts_on ?? ""));

  for (const ev of sorted) {
    const start = parseISO(ev.starts_on as string);
    const rawStartHalf = differenceInCalendarDays(start, rangeStart) * 2 + 1;
    const rawEndHalf = ev.ends_on
      ? differenceInCalendarDays(parseISO(ev.ends_on), rangeStart) * 2 + 1
      : rawStartHalf + 2;

    const startHalf = Math.max(0, rawStartHalf);
    const endHalf = Math.min(maxHalf, Math.max(rawEndHalf, rawStartHalf + 1));
    if (endHalf <= 0 || startHalf >= maxHalf) continue;

    let lane = laneEnds.findIndex((occupiedUntil) => occupiedUntil <= startHalf);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(endHalf);
    } else {
      laneEnds[lane] = endHalf;
    }

    bars.push({
      ...ev,
      left: (startHalf * dayW) / 2 + 1,
      width: Math.max(((endHalf - startHalf) * dayW) / 2 - 2, 10),
      lane,
      continuesLeft: rawStartHalf < 0,
      continuesRight: rawEndHalf > maxHalf,
    });
  }

  return { bars, lanes: Math.max(1, laneEnds.length) };
}

const STATUS_PILL: Record<Booking["status"], string> = {
  pending: "bg-amber-100 text-amber-900 border-amber-300",
  confirmed: "bg-blue-100 text-blue-900 border-blue-300",
  in_progress: "bg-violet-100 text-violet-900 border-violet-300",
  completed: "bg-emerald-100 text-emerald-900 border-emerald-300",
  cancelled: "bg-red-50 text-red-700 border-red-200",
};

export function MultiCalendar({
  rangeStart,
  rangeEnd,
  cursor,
  jobsByDate,
  onDayClick,
  onBook,
  onReschedule,
  onVisibleMonthChange,
}: {
  /** First and last day rendered — the timeline scrolls continuously across every month in between. */
  rangeStart: Date;
  rangeEnd: Date;
  /** Month to bring into view (today if it's the current month). */
  cursor: Date;
  /** LuxeShine bookings keyed by yyyy-MM-dd. */
  jobsByDate: Map<string, Booking[]>;
  /** Open the day panel (jobs + reservations for that day). */
  onDayClick: (date: string) => void;
  /** Open the booking form, prefilled. */
  onBook: (prefill: BookingPrefill) => void;
  /** Drag a job chip to another day to reschedule it. */
  onReschedule?: (id: number, date: string) => void;
  /** Reports the month currently scrolled into view. */
  onVisibleMonthChange?: (month: Date) => void;
}) {
  const [selected, setSelected] = useState<Selected>(null);
  const { dayW, nameW, laneH } = useSizes();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [visibleMonth, setVisibleMonth] = useState<Date>(cursor);

  const fromKey = format(rangeStart, "yyyy-MM-dd");
  const toKey = format(rangeEnd, "yyyy-MM-dd");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const days = useMemo(() => eachDayOfInterval({ start: rangeStart, end: rangeEnd }), [fromKey, toKey]);
  const today = new Date();
  const trackW = days.length * dayW;

  // Month segments for the header band.
  const months = useMemo(() => {
    const segs: { key: string; date: Date; count: number }[] = [];
    for (const d of days) {
      const key = format(d, "yyyy-MM");
      const last = segs[segs.length - 1];
      if (last && last.key === key) last.count += 1;
      else segs.push({ key, date: startOfMonth(d), count: 1 });
    }
    return segs;
  }, [days]);

  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "calendars", fromKey, toKey],
    queryFn: () => apiGet<PropertyCalendar[]>("admin/schedule/calendars", { params: { from: fromKey, to: toKey } }),
  });

  // Local row order so a drag feels instant; seeded from (and reconciled with)
  // the server order, which is persisted via the reorder endpoint.
  const [order, setOrder] = useState<number[]>([]);
  useEffect(() => {
    const ids = (data ?? []).map((p) => p.id);
    setOrder((prev) => {
      const kept = prev.filter((id) => ids.includes(id));
      const added = ids.filter((id) => !kept.includes(id));
      return [...kept, ...added];
    });
  }, [data]);

  const byId = useMemo(() => new Map((data ?? []).map((p) => [p.id, p])), [data]);
  // Fall back to server order on the first render before the order effect runs,
  // so the list never flashes empty.
  const properties = order.length
    ? order.map((id) => byId.get(id)).filter((p): p is PropertyCalendar => p !== undefined)
    : (data ?? []);

  const [rowDragId, setRowDragId] = useState<number | null>(null);
  const reorder = useMutation({
    mutationFn: (ids: number[]) => apiSend("post", "admin/calendar-feeds/reorder", { ids }),
    onError: () => { toast.error("Could not save the new order."); qc.invalidateQueries({ queryKey: ["admin", "calendars"] }); },
  });

  const moveRow = (dragId: number, overId: number) => {
    if (dragId === overId) return;
    const next = order.filter((id) => id !== dragId);
    const at = next.indexOf(overId);
    next.splice(at, 0, dragId);
    setOrder(next);
    reorder.mutate(next);
  };

  // Bring the cursor month (or today) into view when it changes.
  const cursorKey = format(cursor, "yyyy-MM");
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = isSameMonth(today, cursor) ? today : startOfMonth(cursor);
    const idx = differenceInCalendarDays(target, rangeStart);
    el.scrollTo({ left: Math.max(0, idx * dayW - dayW * 2), behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursorKey, fromKey, dayW]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const idx = Math.min(days.length - 1, Math.max(0, Math.floor((el.scrollLeft + dayW * 3) / dayW)));
    const m = startOfMonth(days[idx]);
    if (!isSameMonth(m, visibleMonth)) {
      setVisibleMonth(m);
      onVisibleMonthChange?.(m);
    }
  };

  // ---- Drag-to-pan: grab empty timeline space and drag sideways to scroll ----
  const pan = useRef<{ x: number; left: number } | null>(null);
  const panMoved = useRef(false);
  const [panning, setPanning] = useState(false);

  const onPanPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.pointerType !== "mouse") return; // touch keeps native scrolling
    // Let job chips and reservation bars handle their own drags/clicks.
    if ((e.target as HTMLElement).closest("[data-chip],[data-bar]")) return;
    const el = scrollRef.current;
    if (!el) return;
    pan.current = { x: e.clientX, left: el.scrollLeft };
    panMoved.current = false;
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const p = pan.current;
      const el = scrollRef.current;
      if (!p || !el) return;
      const dx = e.clientX - p.x;
      if (!panMoved.current && Math.abs(dx) < 5) return;
      panMoved.current = true;
      setPanning(true);
      el.scrollLeft = p.left - dx;
    };
    const onUp = () => {
      pan.current = null;
      if (panMoved.current) {
        // Swallow the click that follows a pan so a day isn't opened/created.
        setTimeout(() => { panMoved.current = false; setPanning(false); }, 0);
      } else {
        setPanning(false);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  // ---- Drag a job chip to another day to reschedule ----
  const [jobDrag, setJobDrag] = useState<{ id: number; dayIndex: number; pointerX: number; deltaDay: number } | null>(null);
  const jobDragRef = useRef<typeof jobDrag>(null);
  jobDragRef.current = jobDrag;
  const jobMoved = useRef(false);

  useEffect(() => {
    if (!jobDrag) return;
    const onMove = (e: PointerEvent) => {
      const d = jobDragRef.current;
      if (!d) return;
      const deltaDay = Math.round((e.clientX - d.pointerX) / dayW);
      const clamped = Math.max(-d.dayIndex, Math.min(days.length - 1 - d.dayIndex, deltaDay));
      if (clamped !== 0) jobMoved.current = true;
      setJobDrag({ ...d, deltaDay: clamped });
    };
    const onUp = () => {
      const d = jobDragRef.current;
      if (d && d.deltaDay !== 0 && onReschedule) {
        onReschedule(d.id, format(days[d.dayIndex + d.deltaDay], "yyyy-MM-dd"));
      }
      setJobDrag(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobDrag !== null, dayW]);

  const stickyCol = "sticky left-0 border-r bg-card shadow-[4px_0_6px_-4px_rgba(15,23,42,0.18)]";

  const dayBg = (d: Date) => cn(
    isWeekend(d) && "bg-muted/40",
    isSameDay(d, today) && "bg-primary/10",
    d.getDate() === 1 && "border-l-2 border-l-border",
  );

  const bookForStay = (property: PropertyCalendar, reservation: PropertyReservation) => {
    onBook({
      date: (reservation.ends_on ?? reservation.starts_on) as string,
      notes: `Turnover clean at ${property.name}${property.location ? ` — ${property.location}` : ""} after checkout (${shortLabel(reservation)}).`,
      customerId: property.customer_id,
      jobNotes: reservation.notes ?? null,
      context: {
        property: property.name,
        location: reservation.location || property.location,
        guest: shortLabel(reservation),
        checkIn: reservation.starts_on,
        checkOut: reservation.ends_on,
      },
    });
  };

  return (
    <>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onPointerDown={onPanPointerDown}
        className={cn(
          "overflow-x-auto overscroll-x-contain rounded-2xl border bg-card [-webkit-overflow-scrolling:touch]",
          panning ? "cursor-grabbing select-none" : "cursor-grab",
        )}
      >
        <div style={{ width: nameW + trackW }}>
          {/* Month band */}
          <div className="flex border-b bg-muted/30">
            <div className={cn(stickyCol, "z-30 bg-muted/30")} style={{ width: nameW, minWidth: nameW }}>
              <div className="h-full bg-card px-3 py-1.5 text-xs font-semibold text-primary">{format(visibleMonth, "MMMM yyyy")}</div>
            </div>
            {months.map((m) => (
              <div key={m.key} className="border-l border-border/60 py-1.5" style={{ width: m.count * dayW, minWidth: m.count * dayW }}>
                <span className="sticky px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground" style={{ left: nameW + 4 }}>
                  {format(m.date, "MMMM yyyy")}
                </span>
              </div>
            ))}
          </div>

          {/* Day header */}
          <div className="flex border-b">
            <div
              className={cn(stickyCol, "z-30 flex items-end px-3 pb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground")}
              style={{ width: nameW, minWidth: nameW }}
            >
              Property
            </div>
            {days.map((d) => {
              const isToday = isSameDay(d, today);
              return (
                <div
                  key={d.toISOString()}
                  className={cn("flex flex-col items-center justify-center border-r border-border/40 py-1.5 text-center leading-tight", dayBg(d))}
                  style={{ width: dayW, minWidth: dayW }}
                >
                  <span className="text-[10px] uppercase text-muted-foreground">{format(d, "EEEEE")}</span>
                  <span className={cn(
                    "mt-0.5 flex h-6 w-6 items-center justify-center rounded-full text-sm font-semibold",
                    isToday ? "bg-primary text-primary-foreground" : "text-foreground",
                  )}>
                    {format(d, "d")}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Our jobs row — each job is a draggable chip; drag it to another day to reschedule. */}
          {(() => {
            const CAP = 3; // most lanes shown before collapsing into a "+N" chip
            const cols = days.map((d, i) => {
              const key = format(d, "yyyy-MM-dd");
              return { i, d, key, jobs: (jobsByDate.get(key) ?? []).filter((b) => b.status !== "cancelled") };
            });
            const maxLanes = Math.min(CAP, Math.max(1, ...cols.map((c) => c.jobs.length)));
            const rowH = maxLanes * laneH + 10;
            return (
              <div className="flex border-b bg-primary/[0.03]">
                <div
                  className={cn(stickyCol, "z-20 flex flex-col justify-center gap-0.5 px-3 py-2 text-sm font-semibold text-primary")}
                  style={{ width: nameW, minWidth: nameW }}
                >
                  <span className="flex items-center gap-1.5"><Briefcase className="h-4 w-4 shrink-0" /><span className="truncate">Our jobs</span></span>
                  {onReschedule ? <span className="hidden text-[10px] font-normal text-muted-foreground sm:block">Drag a job to reschedule it</span> : null}
                </div>

                <div className="relative" style={{ width: trackW, height: rowH }}>
                  {/* Base day cells: tap an empty day to create, a busy day to open it. */}
                  <div className="absolute inset-0 flex">
                    {cols.map(({ d, key, jobs }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => { if (panMoved.current) return; if (jobs.length) { onDayClick(key); } else { onBook({ date: key }); } }}
                        title={jobs.length ? `${jobs.length} job${jobs.length === 1 ? "" : "s"} on ${formatDate(key, "d MMM")}` : `Create a booking on ${formatDate(key, "d MMM")}`}
                        className={cn("group h-full border-r border-border/40 transition-colors hover:bg-primary/10", dayBg(d))}
                        style={{ width: dayW, minWidth: dayW }}
                      >
                        {jobs.length === 0 ? <Plus className="mx-auto h-4 w-4 text-muted-foreground/40 group-hover:text-primary" /> : null}
                      </button>
                    ))}
                  </div>

                  {/* Draggable job chips. */}
                  {cols.flatMap((col) => {
                    const overflow = col.jobs.length > CAP;
                    const shown = overflow ? col.jobs.slice(0, CAP - 1) : col.jobs;
                    const chips = shown.map((job, lane) => {
                      const dragging = jobDrag?.id === job.id;
                      const shift = dragging ? jobDrag!.deltaDay * dayW : 0;
                      return (
                        <button
                          key={job.id}
                          data-chip
                          type="button"
                          onPointerDown={(e) => {
                            if (e.button !== 0 || !onReschedule) return;
                            e.stopPropagation();
                            jobMoved.current = false;
                            setJobDrag({ id: job.id, dayIndex: col.i, pointerX: e.clientX, deltaDay: 0 });
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (jobMoved.current) { jobMoved.current = false; return; }
                            onDayClick(col.key);
                          }}
                          title={`${formatTime24(job.start_time)} · ${job.service?.name ?? "Job"} — ${job.customer?.name ?? ""}${onReschedule ? "\nDrag to another day to reschedule" : ""}`}
                          className={cn(
                            "absolute flex touch-none select-none items-center gap-1 overflow-hidden rounded-md border px-1.5 text-[11px] font-semibold shadow-sm",
                            STATUS_PILL[job.status],
                            onReschedule ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                            dragging && "z-40 shadow-lg ring-2 ring-primary/50",
                          )}
                          style={{ left: col.i * dayW + 2, width: dayW - 4, top: lane * laneH + 5, height: laneH - 6, zIndex: dragging ? 40 : 10, transform: shift ? `translateX(${shift}px)` : undefined }}
                        >
                          <span className="truncate tabular-nums">{formatTime24(job.start_time)}</span>
                        </button>
                      );
                    });
                    if (overflow) {
                      chips.push(
                        <button
                          key={`more-${col.i}`}
                          data-chip
                          type="button"
                          onClick={(e) => { e.stopPropagation(); onDayClick(col.key); }}
                          title={`${col.jobs.length} jobs on ${formatDate(col.key, "d MMM")}`}
                          className="absolute flex items-center justify-center rounded-md border border-dashed border-primary/40 bg-primary/5 text-[10px] font-bold text-primary"
                          style={{ left: col.i * dayW + 2, width: dayW - 4, top: (CAP - 1) * laneH + 5, height: laneH - 6, zIndex: 10 }}
                        >
                          +{col.jobs.length - (CAP - 1)}
                        </button>,
                      );
                    }
                    return chips;
                  })}
                </div>
              </div>
            );
          })()}

          {/* Property rows */}
          {isLoading ? (
            <div className="p-8 text-center text-sm text-muted-foreground">Loading calendars…</div>
          ) : properties.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
              <CalendarCheck className="h-6 w-6" />
              <p>No active property calendars. Add an Airbnb or iCal feed under Integrations.</p>
            </div>
          ) : (
            properties.map((property) => {
              const { bars, lanes } = layoutRow(property.events, rangeStart, days.length, dayW);
              const rowH = Math.max(lanes * laneH + 12, 48);
              const bookNote = `Clean at ${property.name}${property.location ? ` — ${property.location}` : ""}`;
              return (
                <div
                  key={property.id}
                  className={cn("flex border-b last:border-b-0", rowDragId === property.id && "opacity-50")}
                  onDragOver={(e) => { if (rowDragId !== null) e.preventDefault(); }}
                  onDrop={(e) => { e.preventDefault(); if (rowDragId !== null) moveRow(rowDragId, property.id); setRowDragId(null); }}
                >
                  <div
                    className={cn(stickyCol, "z-20 flex items-center gap-1.5 px-2 py-2")}
                    style={{ width: nameW, minWidth: nameW }}
                  >
                    <span
                      draggable
                      onDragStart={() => setRowDragId(property.id)}
                      onDragEnd={() => setRowDragId(null)}
                      title="Drag to reorder"
                      className="shrink-0 cursor-grab touch-none text-muted-foreground active:cursor-grabbing"
                    >
                      <GripVertical className="h-4 w-4" />
                    </span>
                    <div className="flex min-w-0 flex-col justify-center gap-0.5">
                    <span className="flex items-center gap-1.5 text-sm font-semibold leading-tight">
                      <Home className="hidden h-3.5 w-3.5 shrink-0 text-primary sm:block" />
                      <span className="line-clamp-2 sm:truncate" title={property.name}>{property.name}</span>
                    </span>
                    {property.location ? (
                      <span className="hidden items-center gap-1 truncate text-xs text-muted-foreground sm:flex" title={property.location}>
                        <MapPin className="h-3 w-3 shrink-0" /><span className="truncate">{property.location}</span>
                      </span>
                    ) : null}
                    </div>
                  </div>

                  <div className="relative" style={{ width: trackW, height: rowH }}>
                    <div className="absolute inset-0 flex">
                      {days.map((d) => {
                        const key = format(d, "yyyy-MM-dd");
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => { if (panMoved.current) return; onBook({
                              date: key,
                              notes: bookNote,
                              customerId: property.customer_id,
                              context: { property: property.name, location: property.location },
                            }); }}
                            title={`Create a booking at ${property.name} on ${formatDate(key, "d MMM")}`}
                            className={cn("group h-full border-r border-border/40 transition-colors hover:bg-primary/10", dayBg(d))}
                            style={{ width: dayW, minWidth: dayW }}
                          >
                            <Plus className="mx-auto hidden h-3.5 w-3.5 text-primary/60 sm:group-hover:block" />
                          </button>
                        );
                      })}
                    </div>

                    {bars.map((bar) => {
                      const blocked = bar.status === "blocked";
                      return (
                        <button
                          key={bar.id}
                          data-bar
                          type="button"
                          onClick={() => setSelected({ property, reservation: bar })}
                          title={`${property.name} — ${bar.summary ?? "Reserved"}\nCheck-in: ${bar.starts_on ? formatDate(bar.starts_on, "EEE d MMM") : "—"}\nCheckout: ${bar.ends_on ? formatDate(bar.ends_on, "EEE d MMM") : "—"}`}
                          className={cn(
                            "absolute z-[1] flex items-center gap-1 overflow-hidden text-left text-[11px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                            blocked
                              ? "border border-dashed border-slate-300 bg-slate-100 px-2 text-slate-500"
                              : "bg-teal-600 text-white shadow-sm hover:bg-teal-700",
                            bar.continuesLeft ? "rounded-l-none" : "rounded-l-md",
                            bar.continuesRight ? "rounded-r-none" : "rounded-r-md",
                          )}
                          style={{ left: bar.left, width: bar.width, top: bar.lane * laneH + 6, height: laneH - 6 }}
                        >
                          {!blocked && !bar.continuesLeft ? (
                            <span className="flex h-full shrink-0 items-center bg-emerald-400 px-0.5" aria-label="Check-in"><LogIn className="h-3 w-3 text-emerald-950" /></span>
                          ) : null}
                            {bar.notes ? <span className="ml-0.5 shrink-0" title={bar.notes}>📝</span> : null}
                          {bar.width > 60 ? <span className={cn("min-w-0 flex-1 truncate", !blocked && "px-0.5")}>{shortLabel(bar)}</span> : <span className="flex-1" />}
                          {!blocked && !bar.continuesRight ? (
                            <span className="flex h-full shrink-0 items-center bg-rose-400 px-0.5" aria-label="Checkout"><LogOut className="h-3 w-3 text-rose-950" /></span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="flex h-3.5 overflow-hidden rounded">
            <span className="w-2 bg-emerald-400" /><span className="w-5 bg-teal-600" /><span className="w-2 bg-rose-400" />
          </span>
          Guest stay: <LogIn className="h-3 w-3 text-emerald-600" /> check-in → <LogOut className="h-3 w-3 text-rose-600" /> checkout
        </span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded border border-dashed border-slate-300 bg-slate-100" />Blocked</span>
        <span className="flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded-full border border-green-300 bg-green-100 text-[9px] font-bold text-green-900">2</span>Our jobs that day</span>
        <span className="w-full sm:w-auto">Scroll sideways to move between months · tap a stay to create a booking for it.</span>
      </div>

      {/* Reservation detail */}
      <Sheet open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle className="pr-8">{selected ? shortLabel(selected.reservation) : "Reservation"}</SheetTitle>
          </SheetHeader>
          {selected ? (
            <div className="space-y-4 py-4 text-sm">
              <div className="rounded-xl border bg-muted/30 p-3">
                <p className="flex items-center gap-2 font-semibold"><Home className="h-4 w-4 text-primary" />{selected.property.name}</p>
                {selected.property.location || selected.reservation.location ? (
                  <p className="mt-1 flex items-start gap-1.5 text-muted-foreground">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{selected.reservation.location || selected.property.location}</span>
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">No location set — add one in Integrations.</p>
                )}
                {selected.property.customer_name ? (
                  <p className="mt-1 flex items-center gap-1.5 text-muted-foreground"><UserRound className="h-4 w-4" />Billed to {selected.property.customer_name}</p>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-700"><LogIn className="h-4 w-4" />Check-in</p>
                  <p className="mt-1 text-base font-semibold">{selected.reservation.starts_on ? formatDate(selected.reservation.starts_on, "EEE d MMM") : "—"}</p>
                  {selected.reservation.starts_on ? <p className="text-xs text-muted-foreground">{formatDate(selected.reservation.starts_on, "yyyy")}</p> : null}
                </div>
                <div className="rounded-xl border-2 border-rose-300 bg-rose-50 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-rose-700"><LogOut className="h-4 w-4" />Checkout</p>
                  <p className="mt-1 text-base font-semibold">{selected.reservation.ends_on ? formatDate(selected.reservation.ends_on, "EEE d MMM") : "—"}</p>
                  {selected.reservation.ends_on ? <p className="text-xs text-muted-foreground">Turnover clean day</p> : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={selected.reservation.status === "blocked" ? "secondary" : "default"}>
                  {selected.reservation.status === "blocked" ? "Blocked" : "Reserved"}
                </Badge>
                <Badge variant="outline" className="capitalize">{selected.property.source.replace("_", ".")}</Badge>
                {selected.reservation.nights != null ? (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground"><Moon className="h-3 w-3" />{selected.reservation.nights} night{selected.reservation.nights === 1 ? "" : "s"}</span>
                ) : null}
              </div>

              {selected.reservation.summary ? (
                <p className="break-words rounded-xl bg-muted/40 p-3 text-xs text-muted-foreground">{selected.reservation.summary}</p>
              ) : null}

              <NotesEditor
                label="Notes for this job"
                value={selected.reservation.notes}
                placeholder="e.g. Extra linen, guest late checkout, key in lockbox…"
                save={async (notes) => {
                  await saveStayNotes(selected.reservation.id)(notes);
                  setSelected((s) => (s ? { ...s, reservation: { ...s.reservation, notes } } : s));
                }}
                invalidate={[["admin", "calendars"], ["admin", "schedule"]]}
              />

              <div className="space-y-2 pt-2">
                <Button
                  className="h-12 w-full text-base"
                  onClick={() => { const s = selected; setSelected(null); bookForStay(s.property, s.reservation); }}
                >
                  <CalendarPlus className="h-5 w-5" /> Create booking for this job
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  Opens a booking on the checkout day{selected.reservation.ends_on ? ` (${formatDate(selected.reservation.ends_on, "d MMM")})` : ""} where you can assign your staff.
                </p>
                {!selected.property.customer_id ? (
                  <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Tip: link a customer to this listing in Integrations and it will be filled in automatically.
                  </p>
                ) : null}
                {selected.reservation.ends_on ? (
                  <Button
                    variant="outline"
                    className="h-11 w-full"
                    onClick={() => { const d = selected.reservation.ends_on as string; setSelected(null); onDayClick(d); }}
                  >
                    See jobs on {formatDate(selected.reservation.ends_on, "d MMM")}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
