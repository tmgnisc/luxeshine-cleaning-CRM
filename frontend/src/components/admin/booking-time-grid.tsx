"use client";

import { cn } from "@/lib/utils";
import type { Booking, BookingStatus } from "@/lib/types";
import { format, isSameDay } from "date-fns";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

const HOUR_PX = 56; // height of one hour row
const SNAP_MIN = 15; // drag snapping granularity
const MIN_DURATION_H = 0.5;

const BLOCK_STYLE: Record<BookingStatus, string> = {
  pending: "border-amber-400 bg-amber-50 text-amber-900",
  confirmed: "border-blue-500 bg-blue-50 text-blue-900",
  in_progress: "border-violet-500 bg-violet-50 text-violet-900",
  completed: "border-emerald-500 bg-emerald-50 text-emerald-900",
  cancelled: "border-red-400 bg-red-50 text-red-800",
};

function minutesOf(time: string): number {
  const [h, m] = (time ?? "").split(":").map(Number);
  if (Number.isNaN(h)) return 0;
  return h * 60 + (m || 0);
}

function timeFromMinutes(total: number): string {
  const mins = ((Math.round(total) % 1440) + 1440) % 1440;
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

function snap(min: number): number {
  return Math.round(min / SNAP_MIN) * SNAP_MIN;
}

function gutterLabel(hour: number, time24: boolean): string {
  if (time24) return `${String(hour).padStart(2, "0")}:00`;
  const suffix = hour >= 12 ? "pm" : "am";
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve} ${suffix}`;
}

function blockTime(time: string, time24: boolean): string {
  const total = minutesOf(time);
  if (time24) return timeFromMinutes(total);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const suffix = h >= 12 ? "pm" : "am";
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${twelve}${suffix}` : `${twelve}:${String(m).padStart(2, "0")}${suffix}`;
}

interface Placed {
  booking: Booking;
  start: number;
  end: number;
  lane: number;
  lanes: number;
}

/** Group a day's bookings into overlap clusters and assign side-by-side lanes. */
function layoutDay(items: Booking[]): Placed[] {
  const sorted = [...items]
    .map((b) => ({ booking: b, start: minutesOf(b.start_time), end: minutesOf(b.start_time) + Math.max(MIN_DURATION_H, b.duration_hours) * 60 }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const result: Placed[] = [];
  let cluster: Array<{ booking: Booking; start: number; end: number; lane: number }> = [];
  let clusterEnd = -1;

  const flush = () => {
    const lanes = cluster.reduce((max, c) => Math.max(max, c.lane + 1), 0);
    for (const c of cluster) result.push({ ...c, lanes });
    cluster = [];
    clusterEnd = -1;
  };

  for (const ev of sorted) {
    if (cluster.length && ev.start >= clusterEnd) flush();
    const taken = new Set(cluster.filter((c) => c.end > ev.start).map((c) => c.lane));
    let lane = 0;
    while (taken.has(lane)) lane++;
    cluster.push({ ...ev, lane });
    clusterEnd = Math.max(clusterEnd, ev.end);
  }
  flush();
  return result;
}

type Drag =
  | { id: number; mode: "move"; dayIndex: number; start: number; durationH: number; pointerX: number; pointerY: number; deltaMin: number; deltaDay: number }
  | { id: number; mode: "resize"; dayIndex: number; start: number; durationH: number; pointerY: number; deltaMin: number };

/**
 * Google-Calendar-style time grid: a column per visible day, hour rows, and
 * each job drawn as a block sized by its duration. Drag a block to move it
 * (changes day and/or start time); drag its bottom handle to stretch or
 * shorten the working duration. Click a block to open it.
 */
export function BookingTimeGrid({
  days,
  byDate,
  onBookingClick,
  onMove,
  onResize,
  onCreate,
  time24 = false,
}: {
  days: Date[];
  byDate: Map<string, Booking[]>;
  onBookingClick: (id: number) => void;
  /** Reschedule to a new day and/or start time. */
  onMove?: (id: number, date: string, startTime: string) => void;
  /** Stretch/shorten the working duration (hours). */
  onResize?: (id: number, hours: number) => void;
  /** Click an empty slot to create a booking at that day/time. */
  onCreate?: (date: string, startTime: string) => void;
  time24?: boolean;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const colWidthRef = useRef(1);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  // True once a drag has actually moved, so the click that follows pointerup
  // doesn't also open the booking.
  const movedRef = useRef(false);

  // Visible hour range: fit all jobs, with a sensible 7am–8pm default.
  const [startHour, endHour] = useMemo(() => {
    let min = 7 * 60;
    let max = 20 * 60;
    for (const day of days) {
      for (const b of byDate.get(format(day, "yyyy-MM-dd")) ?? []) {
        const s = minutesOf(b.start_time);
        const e = s + Math.max(MIN_DURATION_H, b.duration_hours) * 60;
        min = Math.min(min, s);
        max = Math.max(max, e);
      }
    }
    return [Math.max(0, Math.floor(min / 60)), Math.min(24, Math.ceil(max / 60))];
  }, [days, byDate]);

  const gridStart = startHour * 60;
  const gridMinutes = (endHour - startHour) * 60;
  const gridHeight = (gridMinutes / 60) * HOUR_PX;
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);

  useLayoutEffect(() => {
    const measure = () => {
      if (columnsRef.current) colWidthRef.current = columnsRef.current.offsetWidth / Math.max(1, days.length);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [days.length]);

  // Commit the current drag to the server. Reads the latest drag from a ref so
  // the window listeners below never see a stale value.
  const commit = () => {
    const d = dragRef.current;
    if (!d) return;
    if (d.mode === "resize" && onResize) {
      const newDur = Math.min(24, Math.max(MIN_DURATION_H, (d.durationH * 60 + d.deltaMin) / 60));
      if (Math.abs(newDur - d.durationH) >= 0.01) onResize(d.id, Math.round(newDur * 4) / 4);
    } else if (d.mode === "move" && onMove) {
      const newDayIndex = Math.min(days.length - 1, Math.max(0, d.dayIndex + d.deltaDay));
      const newStart = Math.max(0, Math.min(1440 - d.durationH * 60, snap(d.start + d.deltaMin)));
      const date = format(days[newDayIndex], "yyyy-MM-dd");
      const origDate = format(days[d.dayIndex], "yyyy-MM-dd");
      if (newStart !== d.start || date !== origDate) onMove(d.id, date, timeFromMinutes(newStart));
    }
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;

  // While a drag is active, track the pointer on the window so it keeps working
  // past the grid's edges and over other elements.
  const active = drag !== null;
  useEffect(() => {
    if (!active) return;
    const onMovePointer = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const deltaMin = snap((e.clientY - d.pointerY) / HOUR_PX * 60);
      if (d.mode === "resize") {
        if (deltaMin) movedRef.current = true;
        setDrag({ ...d, deltaMin });
      } else {
        const deltaDay = days.length > 1 ? Math.round((e.clientX - d.pointerX) / colWidthRef.current) : 0;
        if (deltaMin || deltaDay) movedRef.current = true;
        setDrag({ ...d, deltaMin, deltaDay });
      }
    };
    const onUpPointer = () => { commitRef.current(); setDrag(null); };
    window.addEventListener("pointermove", onMovePointer);
    window.addEventListener("pointerup", onUpPointer);
    return () => {
      window.removeEventListener("pointermove", onMovePointer);
      window.removeEventListener("pointerup", onUpPointer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  return (
    <div className="overflow-hidden rounded-2xl border bg-card">
      {/* Day headers */}
      <div className="flex border-b bg-muted/40">
        <div className="w-14 shrink-0 border-r" />
        {days.map((day) => {
          const isToday = isSameDay(day, new Date());
          return (
            <div key={day.toISOString()} className="flex-1 border-r py-2 text-center last:border-r-0">
              <div className="text-xs font-medium text-muted-foreground">{format(day, "EEE")}</div>
              <div className={cn("mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold", isToday && "bg-primary text-primary-foreground")}>
                {format(day, "d")}
              </div>
            </div>
          );
        })}
      </div>

      {/* Scrollable grid body */}
      <div className="max-h-[70vh] overflow-y-auto">
        <div className="flex">
          {/* Hour gutter */}
          <div className="w-14 shrink-0 border-r">
            {hours.map((h) => (
              <div key={h} style={{ height: HOUR_PX }} className="relative">
                <span className="absolute -top-2 right-1.5 text-[10px] tabular-nums text-muted-foreground">{gutterLabel(h, time24)}</span>
              </div>
            ))}
          </div>

          {/* Day columns */}
          <div ref={columnsRef} className="flex flex-1" style={{ height: gridHeight }}>
            {days.map((day, dayIndex) => {
              const key = format(day, "yyyy-MM-dd");
              const placed = layoutDay(byDate.get(key) ?? []);
              return (
                <div
                  key={key}
                  className="relative flex-1 border-r last:border-r-0"
                  onClick={(e) => {
                    if (!onCreate || drag) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const min = snap(gridStart + (e.clientY - rect.top) / HOUR_PX * 60);
                    onCreate(key, timeFromMinutes(Math.max(0, Math.min(1410, min))));
                  }}
                >
                  {/* Hour lines */}
                  {hours.map((h, i) => (
                    <div key={h} style={{ top: i * HOUR_PX, height: HOUR_PX }} className="pointer-events-none absolute inset-x-0 border-t border-border/60 first:border-t-0" />
                  ))}

                  {placed.map(({ booking: b, start, lane, lanes }) => {
                    const dragging = drag?.id === b.id;
                    const previewStart = dragging && drag.mode === "move" ? Math.max(0, Math.min(1440 - b.duration_hours * 60, snap(start + drag.deltaMin))) : start;
                    const previewDur = dragging && drag.mode === "resize" ? Math.min(24, Math.max(MIN_DURATION_H, (b.duration_hours * 60 + drag.deltaMin) / 60)) : b.duration_hours;
                    const shiftDay = dragging && drag.mode === "move" ? drag.deltaDay : 0;
                    const top = (previewStart - gridStart) / 60 * HOUR_PX;
                    const height = Math.max(20, previewDur * HOUR_PX);
                    const width = 100 / lanes;
                    const isQuote = b.booking_type === "quote";
                    return (
                      <div
                        key={b.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (movedRef.current) { movedRef.current = false; return; }
                          onBookingClick(b.id);
                        }}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || !onMove) return;
                          e.stopPropagation();
                          e.preventDefault();
                          movedRef.current = false;
                          setDrag({ id: b.id, mode: "move", dayIndex, start, durationH: b.duration_hours, pointerX: e.clientX, pointerY: e.clientY, deltaMin: 0, deltaDay: 0 });
                        }}
                        title={`${blockTime(b.start_time, time24)} · ${b.duration_hours}h · ${b.service?.name ?? ""} — ${b.customer?.name ?? ""}${b.cleaner?.name ? `\nStaff: ${b.cleaner.name}` : "\nUnassigned"}`}
                        style={{
                          top,
                          height,
                          left: `calc(${lane * width}% + 2px)`,
                          width: `calc(${width}% - 4px)`,
                          transform: shiftDay ? `translateX(${shiftDay * colWidthRef.current}px)` : undefined,
                          zIndex: dragging ? 30 : 10,
                        }}
                        className={cn(
                          "absolute touch-none select-none overflow-hidden rounded-md border-l-2 px-1.5 py-1 text-[11px] leading-tight shadow-sm transition-shadow",
                          onMove ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                          isQuote ? "border-dashed border-violet-500 bg-violet-50 text-violet-900" : BLOCK_STYLE[b.status],
                          b.status === "cancelled" && "opacity-70",
                          dragging && "shadow-lg ring-2 ring-primary/40",
                        )}
                      >
                        <div className="flex items-center gap-1 font-semibold tabular-nums">
                          {blockTime(b.start_time, time24)}
                          {isQuote ? <span className="rounded bg-violet-200 px-1 text-[8px] font-bold uppercase text-violet-800">Quote</span> : null}
                        </div>
                        <div className="truncate font-medium">{b.customer?.name ?? b.service?.name}</div>
                        {height > 42 ? <div className="truncate text-[10px] opacity-80">{b.service?.name}</div> : null}
                        {height > 56 ? (
                          <div className={cn("truncate text-[10px]", b.cleaner?.name ? "opacity-90" : "italic opacity-70")}>
                            {b.cleaner?.name ? `👤 ${b.cleaner.name}` : "Unassigned"}
                          </div>
                        ) : null}
                        {onResize ? (
                          <div
                            onPointerDown={(e) => {
                              if (e.button !== 0) return;
                              e.stopPropagation();
                              e.preventDefault();
                              movedRef.current = false;
                              setDrag({ id: b.id, mode: "resize", dayIndex, start, durationH: b.duration_hours, pointerY: e.clientY, deltaMin: 0 });
                            }}
                            onClick={(e) => e.stopPropagation()}
                            title="Drag to stretch or shorten"
                            className="absolute inset-x-0 bottom-0 flex h-2.5 cursor-ns-resize items-center justify-center"
                          >
                            <span className="h-0.5 w-5 rounded-full bg-current opacity-40" />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
