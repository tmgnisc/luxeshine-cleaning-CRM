"use client";

import { BookingStatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatDate, formatTime, formatTime24 } from "@/lib/format";
import { BOOKING_STATUS } from "@/lib/status";
import { cn } from "@/lib/utils";
import type { Booking, BookingStatus, CalendarEvent } from "@/lib/types";
import { eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, startOfMonth, startOfWeek } from "date-fns";
import { CalendarPlus, ClipboardList, Home, Plus } from "lucide-react";
import { useState } from "react";

export const STATUS_DOT: Record<BookingStatus, string> = {
  pending: "bg-amber-400", confirmed: "bg-blue-500", in_progress: "bg-violet-500",
  completed: "bg-emerald-500", cancelled: "bg-red-400",
};
const STATUS_CHIP: Record<BookingStatus, string> = {
  pending: "border-amber-400 bg-amber-50 text-amber-900",
  confirmed: "border-blue-500 bg-blue-50 text-blue-900",
  in_progress: "border-violet-500 bg-violet-50 text-violet-900",
  completed: "border-emerald-500 bg-emerald-50 text-emerald-900",
  cancelled: "border-red-400 bg-red-50 text-red-800 line-through",
};

/** Grid range (Mon–Sun weeks) covering the cursor's month. */
export function monthGridRange(cursor: Date) {
  const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 });
  const end = endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 });
  return { start, end, from: format(start, "yyyy-MM-dd"), to: format(end, "yyyy-MM-dd") };
}

export function QuoteTag({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full bg-violet-100 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-violet-800", className)}>
      Quote
    </span>
  );
}

/**
 * Month calendar of bookings (and optionally Airbnb events). Drag a job to
 * another day to reschedule it; click a day for its details.
 */
export function BookingMonthCalendar({
  cursor,
  byDate,
  eventsByDate,
  onBookingClick,
  onCreate,
  onReschedule,
  onDayClick,
  time24 = false,
}: {
  cursor: Date;
  byDate: Map<string, Booking[]>;
  eventsByDate?: Map<string, CalendarEvent[]>;
  onBookingClick: (id: number) => void;
  /** Omit to hide all "create a booking" affordances (e.g. the cleaner portal). */
  onCreate?: (date: string) => void;
  onReschedule?: (id: number, date: string) => void;
  /** Override the built-in day panel (e.g. to show Airbnb stays too). */
  onDayClick?: (date: string) => void;
  /** Render times on a 24-hour clock (used in the staff/cleaner portal). */
  time24?: boolean;
}) {
  const ft = time24 ? formatTime24 : formatTime;
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const { start, end } = monthGridRange(cursor);
  const days = eachDayOfInterval({ start, end });

  const openDay = (key: string) => (onDayClick ? onDayClick(key) : setSelected(key));

  const onDrop = (dateKey: string, e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(null);
    const id = Number(e.dataTransfer.getData("text/plain"));
    if (!id || !onReschedule) return;
    for (const [date, list] of byDate) {
      if (list.some((b) => b.id === id)) {
        if (date !== dateKey) onReschedule(id, dateKey);
        return;
      }
    }
  };

  const selectedBookings = selected ? (byDate.get(selected) ?? []).slice().sort((a, b) => a.start_time.localeCompare(b.start_time)) : [];

  return (
    <>
      <p className="hidden text-xs text-muted-foreground sm:block">
        {onCreate
          ? <>Tip: drag a job to another day to reschedule it, click the <Plus className="inline h-3 w-3" /> on a day to create a booking, or click a job to open it.</>
          : "Tip: click a day to see its jobs, or click a job to open it."}
      </p>

      <Card className="overflow-hidden rounded-2xl">
        <div className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs font-medium text-muted-foreground">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-2">{d}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((day) => {
            const key = format(day, "yyyy-MM-dd");
            const items = (byDate.get(key) ?? []).slice().sort((a, b) => a.start_time.localeCompare(b.start_time));
            const dayEvents = eventsByDate?.get(key) ?? [];
            const inMonth = isSameMonth(day, cursor);
            const isToday = isSameDay(day, new Date());
            return (
              <div
                key={key}
                onClick={() => openDay(key)}
                onDragOver={(e) => { e.preventDefault(); setDragOver(key); }}
                onDragLeave={() => setDragOver((k) => (k === key ? null : k))}
                onDrop={(e) => onDrop(key, e)}
                className={cn(
                  "group relative min-h-16 cursor-pointer border-b border-r p-1 text-left align-top transition-colors sm:min-h-28 sm:p-1.5",
                  !inMonth && "bg-muted/20 text-muted-foreground",
                  dragOver === key ? "bg-primary/10 ring-2 ring-inset ring-primary/40" : "hover:bg-muted/40",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className={cn("text-sm", isToday && "flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground")}>
                    {format(day, "d")}
                  </span>
                  {onCreate ? (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onCreate(key); }}
                      title="Create a booking on this day"
                      className="hidden h-5 w-5 items-center justify-center rounded-md text-muted-foreground opacity-0 transition hover:bg-primary hover:text-primary-foreground group-hover:opacity-100 sm:flex"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
                {/* Phones: compact dots */}
                {items.length + dayEvents.length > 0 ? (
                  <div className="mt-1 flex flex-wrap items-center gap-0.5 sm:hidden">
                    {dayEvents.slice(0, 1).map((ev) => (
                      <span key={`m-ev-${ev.id}`} className={cn("h-1.5 w-1.5 rounded-full", ev.is_checkout ? "bg-rose-500" : "bg-violet-400")} />
                    ))}
                    {items.slice(0, 3).map((b) => (
                      <span key={`m-${b.id}`} className={cn("h-1.5 w-1.5 rounded-full", b.booking_type === "quote" ? "bg-violet-600" : STATUS_DOT[b.status])} />
                    ))}
                    {items.length > 3 ? <span className="text-[9px] font-semibold text-muted-foreground">+{items.length - 3}</span> : null}
                  </div>
                ) : null}
                <div className="mt-1 hidden space-y-1 sm:block">
                  {dayEvents.slice(0, 2).map((ev) => (
                    <div
                      key={`ev-${ev.id}`}
                      title={`${ev.feed_name ?? "Calendar"}: ${ev.summary ?? "Reserved"}${ev.is_checkout ? " (checkout)" : ev.is_checkin ? " (check-in)" : ""}`}
                      className={cn(
                        "flex w-full items-center gap-1 truncate rounded-md border-l-2 px-1.5 py-0.5 text-left text-[11px] leading-tight",
                        ev.is_checkout ? "border-rose-500 bg-rose-50 text-rose-900" : "border-violet-400 bg-violet-50 text-violet-900",
                      )}
                    >
                      <Home className="h-3 w-3 shrink-0" />
                      <span className="truncate">{ev.is_checkout ? "Checkout" : ev.is_checkin ? "Check-in" : ev.feed_name ?? "Reserved"}</span>
                    </div>
                  ))}
                  {items.slice(0, 3).map((b) => (
                    <button
                      key={b.id}
                      draggable={!!onReschedule}
                      onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData("text/plain", String(b.id)); e.dataTransfer.effectAllowed = "move"; }}
                      onClick={(e) => { e.stopPropagation(); onBookingClick(b.id); }}
                      title={`${b.booking_type === "quote" ? "Quote visit · " : ""}${ft(b.start_time)} · ${b.service?.name ?? ""} — ${b.customer?.name ?? ""}`}
                      className={cn(
                        "flex w-full items-center gap-1 truncate rounded-md border-l-2 px-1.5 py-0.5 text-left text-[11px] leading-tight",
                        b.booking_type === "quote" ? "border-dashed border-violet-500 bg-violet-50 text-violet-900" : STATUS_CHIP[b.status],
                      )}
                    >
                      <span className="font-medium">{ft(b.start_time)}</span>
                      {b.booking_type === "quote" ? <QuoteTag /> : null}
                      <span className="truncate">{b.customer?.name ?? b.service?.name}</span>
                    </button>
                  ))}
                  {items.length > 3 ? (
                    <button
                      onClick={(e) => { e.stopPropagation(); openDay(key); }}
                      className="w-full rounded-md px-1.5 text-left text-[11px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      +{items.length - 3} more
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {(Object.keys(BOOKING_STATUS) as BookingStatus[]).map((s) => (
          <span key={s} className="flex items-center gap-1.5"><span className={cn("h-2 w-2 rounded-full", STATUS_DOT[s])} />{BOOKING_STATUS[s].label}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm border border-dashed border-violet-500 bg-violet-50" />Quote visit</span>
        {eventsByDate ? (
          <>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-violet-400" />Airbnb / external reservation</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-500" />Checkout (turnover)</span>
          </>
        ) : null}
      </div>

      {/* Built-in day panel (used when no onDayClick override is given) */}
      <Sheet open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader><SheetTitle>{selected ? formatDate(selected, "EEEE, d MMM yyyy") : ""}</SheetTitle></SheetHeader>
          <div className="space-y-2 py-4">
            {onCreate ? (
              <Button className="h-11 w-full" onClick={() => { if (selected) onCreate(selected); setSelected(null); }}>
                <CalendarPlus className="h-4 w-4" /> Create a booking on this day
              </Button>
            ) : null}
            {selectedBookings.length === 0 ? (
              <p className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground"><ClipboardList className="h-5 w-5" />No jobs scheduled.</p>
            ) : (
              selectedBookings.map((b) => <DayBookingRow key={b.id} booking={b} time24={time24} onClick={() => { onBookingClick(b.id); setSelected(null); }} />)
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

export function DayBookingRow({ booking: b, onClick, time24 = false }: { booking: Booking; onClick: () => void; time24?: boolean }) {
  return (
    <button onClick={onClick} className="w-full rounded-xl border px-3 py-3 text-left text-sm transition-colors hover:bg-muted/40">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium">
          {(time24 ? formatTime24 : formatTime)(b.start_time)} · {b.service?.name}
          {b.booking_type === "quote" ? <QuoteTag /> : null}
        </span>
        <BookingStatusBadge status={b.status} />
      </div>
      <p className="text-xs text-muted-foreground">{b.customer?.name} · {b.cleaners?.length ? b.cleaners.map((c) => c.name).join(", ") : b.cleaner?.name ?? "Unassigned"}</p>
      {b.internal_notes ? <p className="mt-1 line-clamp-2 text-xs text-amber-800">📝 {b.internal_notes}</p> : null}
    </button>
  );
}
