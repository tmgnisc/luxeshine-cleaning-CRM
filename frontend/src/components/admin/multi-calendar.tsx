"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { apiGet } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Booking, PropertyCalendar, PropertyReservation } from "@/lib/types";
import { useQuery } from "@tanstack/react-query";
import {
  differenceInCalendarDays, eachDayOfInterval, endOfMonth, format, isSameDay, isSameMonth,
  isWeekend, parseISO, startOfMonth,
} from "date-fns";
import { Briefcase, CalendarCheck, CalendarPlus, Home, MapPin, Moon, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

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
    ? { dayW: 42, nameW: 116, laneH: 32 }
    : { dayW: 46, nameW: 208, laneH: 30 };
}

/** "Jo Wichman (airbnbOfficial) - by Airbnb" → "Jo Wichman". Full text stays in the detail sheet. */
function shortLabel(r: PropertyReservation): string {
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
function layoutRow(events: PropertyReservation[], monthStart: Date, dayCount: number, dayW: number) {
  const laneEnds: number[] = []; // last occupied half-day per lane
  const bars: PositionedBar[] = [];
  const maxHalf = dayCount * 2;

  const sorted = [...events]
    .filter((e) => e.starts_on)
    .sort((a, b) => (a.starts_on ?? "").localeCompare(b.starts_on ?? ""));

  for (const ev of sorted) {
    const start = parseISO(ev.starts_on as string);
    const rawStartHalf = differenceInCalendarDays(start, monthStart) * 2 + 1;
    const rawEndHalf = ev.ends_on
      ? differenceInCalendarDays(parseISO(ev.ends_on), monthStart) * 2 + 1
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

function barClasses(status: PropertyReservation["status"]): string {
  if (status === "blocked") {
    return "bg-slate-100 text-slate-500 border border-dashed border-slate-300";
  }
  return "bg-teal-600 text-white shadow-sm hover:bg-teal-700";
}

const STATUS_PILL: Record<Booking["status"], string> = {
  pending: "bg-amber-100 text-amber-900 border-amber-300",
  confirmed: "bg-green-100 text-green-900 border-green-300",
  in_progress: "bg-blue-100 text-blue-900 border-blue-300",
  completed: "bg-teal-100 text-teal-900 border-teal-300",
  cancelled: "bg-red-50 text-red-700 border-red-200",
};

export function MultiCalendar({
  cursor,
  jobsByDate,
  onDayClick,
  onBook,
}: {
  cursor: Date;
  /** LuxeShine bookings keyed by yyyy-MM-dd. */
  jobsByDate: Map<string, Booking[]>;
  /** Open the day panel (jobs + reservations for that day). */
  onDayClick: (date: string) => void;
  /** Start a new booking on a day, optionally with prefilled notes. */
  onBook: (date: string, notes?: string) => void;
}) {
  const [selected, setSelected] = useState<Selected>(null);
  const { dayW, nameW, laneH } = useSizes();
  const scrollRef = useRef<HTMLDivElement>(null);

  const monthStart = startOfMonth(cursor);
  const monthEnd = endOfMonth(cursor);
  const monthKey = format(monthStart, "yyyy-MM-dd");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const days = useMemo(() => eachDayOfInterval({ start: monthStart, end: monthEnd }), [monthKey]);
  const today = new Date();
  const trackW = days.length * dayW;

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "calendars", monthKey, format(monthEnd, "yyyy-MM-dd")],
    queryFn: () => apiGet<PropertyCalendar[]>("admin/schedule/calendars", {
      params: { from: monthKey, to: format(monthEnd, "yyyy-MM-dd") },
    }),
  });
  const properties = data ?? [];

  // Bring today (or the 1st) into view whenever the month changes.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const idx = isSameMonth(today, cursor) ? today.getDate() - 1 : 0;
    el.scrollLeft = Math.max(0, idx * dayW - dayW * 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthKey, dayW]);

  const stickyCol = "sticky left-0 border-r bg-card shadow-[4px_0_6px_-4px_rgba(15,23,42,0.18)]";

  const dayBg = (d: Date) => cn(
    isWeekend(d) && "bg-muted/40",
    isSameDay(d, today) && "bg-primary/10",
  );

  return (
    <>
      <div ref={scrollRef} className="overflow-x-auto overscroll-x-contain rounded-2xl border bg-card [-webkit-overflow-scrolling:touch]">
        <div style={{ width: nameW + trackW }}>
          {/* Header */}
          <div className="flex border-b">
            <div
              className={cn(stickyCol, "z-30 flex items-end px-3 pb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground")}
              style={{ width: nameW, minWidth: nameW }}
            >
              {format(cursor, "MMM yyyy")}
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

          {/* Our jobs row */}
          <div className="flex border-b bg-primary/[0.03]">
            <div
              className={cn(stickyCol, "z-20 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-primary")}
              style={{ width: nameW, minWidth: nameW }}
            >
              <Briefcase className="h-4 w-4 shrink-0" />
              <span className="truncate">Our jobs</span>
            </div>
            {days.map((d) => {
              const key = format(d, "yyyy-MM-dd");
              const jobs = (jobsByDate.get(key) ?? []).filter((b) => b.status !== "cancelled");
              const lead = jobs[0]?.status;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => (jobs.length ? onDayClick(key) : onBook(key))}
                  title={jobs.length ? `${jobs.length} job${jobs.length === 1 ? "" : "s"} on ${formatDate(key, "d MMM")}` : `Add a job on ${formatDate(key, "d MMM")}`}
                  className={cn("group flex h-11 items-center justify-center border-r border-border/40 transition-colors hover:bg-primary/10", dayBg(d))}
                  style={{ width: dayW, minWidth: dayW }}
                >
                  {jobs.length ? (
                    <span className={cn("flex h-7 min-w-[1.75rem] items-center justify-center rounded-full border px-1.5 text-xs font-bold", STATUS_PILL[lead!])}>
                      {jobs.length}
                    </span>
                  ) : (
                    <Plus className="h-4 w-4 text-muted-foreground/40 group-hover:text-primary" />
                  )}
                </button>
              );
            })}
          </div>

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
              const { bars, lanes } = layoutRow(property.events, monthStart, days.length, dayW);
              const rowH = Math.max(lanes * laneH + 12, 48);
              const bookNote = `Clean at ${property.name}${property.location ? ` — ${property.location}` : ""}`;
              return (
                <div key={property.id} className="flex border-b last:border-b-0">
                  <div
                    className={cn(stickyCol, "z-20 flex flex-col justify-center gap-0.5 px-3 py-2")}
                    style={{ width: nameW, minWidth: nameW }}
                  >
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

                  <div className="relative" style={{ width: trackW, height: rowH }}>
                    {/* Clickable day cells → book a clean at this property on that day */}
                    <div className="absolute inset-0 flex">
                      {days.map((d) => {
                        const key = format(d, "yyyy-MM-dd");
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => onBook(key, bookNote)}
                            title={`Book a clean at ${property.name} on ${formatDate(key, "d MMM")}`}
                            className={cn("group h-full border-r border-border/40 transition-colors hover:bg-primary/10", dayBg(d))}
                            style={{ width: dayW, minWidth: dayW }}
                          >
                            <Plus className="mx-auto hidden h-3.5 w-3.5 text-primary/60 sm:group-hover:block" />
                          </button>
                        );
                      })}
                    </div>

                    {bars.map((bar) => (
                      <button
                        key={bar.id}
                        type="button"
                        onClick={() => setSelected({ property, reservation: bar })}
                        title={`${property.name} — ${bar.summary ?? "Reserved"}`}
                        className={cn(
                          "absolute z-[1] flex items-center overflow-hidden px-2 text-left text-[11px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                          barClasses(bar.status),
                          bar.continuesLeft ? "rounded-l-none" : "rounded-l-md",
                          bar.continuesRight ? "rounded-r-none" : "rounded-r-md",
                        )}
                        style={{
                          left: bar.left,
                          width: bar.width,
                          top: bar.lane * laneH + 6,
                          height: laneH - 6,
                        }}
                      >
                        {bar.width > 34 ? <span className="truncate">{shortLabel(bar)}</span> : null}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded bg-teal-600" />Guest stay (check-in → checkout)</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded border border-dashed border-slate-300 bg-slate-100" />Blocked</span>
        <span className="flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded-full border border-green-300 bg-green-100 text-[9px] font-bold text-green-900">2</span>Our jobs that day</span>
        <span className="w-full sm:w-auto">Tap an empty day to book a clean · tap a stay to book its turnover.</span>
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
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Check-in</p>
                  <p className="mt-1 font-medium">{selected.reservation.starts_on ? formatDate(selected.reservation.starts_on, "EEE, d MMM yyyy") : "—"}</p>
                </div>
                <div className="rounded-xl border p-3">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Check-out</p>
                  <p className="mt-1 font-medium">{selected.reservation.ends_on ? formatDate(selected.reservation.ends_on, "EEE, d MMM yyyy") : "—"}</p>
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

              <div className="space-y-2 pt-2">
                {selected.reservation.ends_on ? (
                  <Button
                    className="h-11 w-full"
                    onClick={() => {
                      const { property, reservation } = selected;
                      setSelected(null);
                      onBook(
                        reservation.ends_on as string,
                        `Turnover clean at ${property.name}${property.location ? ` — ${property.location}` : ""} after checkout (${shortLabel(reservation)}).`,
                      );
                    }}
                  >
                    <CalendarPlus className="h-4 w-4" /> Book turnover clean · {formatDate(selected.reservation.ends_on, "d MMM")}
                  </Button>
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
