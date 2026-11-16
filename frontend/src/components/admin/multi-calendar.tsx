"use client";

import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { apiGet } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PropertyCalendar, PropertyReservation } from "@/lib/types";
import { useQuery } from "@tanstack/react-query";
import {
  differenceInCalendarDays, eachDayOfInterval, endOfMonth, format, isSameDay,
  isWeekend, parseISO, startOfMonth,
} from "date-fns";
import { CalendarCheck, Home, MapPin, Moon } from "lucide-react";
import { useMemo, useState } from "react";

const DAY_W = 46; // px per day column
const NAME_W = 184; // px for the sticky property column
const LANE_H = 26; // px per stacked reservation lane

type Selected = { property: PropertyCalendar; reservation: PropertyReservation } | null;

type PositionedBar = PropertyReservation & { startIdx: number; span: number; lane: number; continuesLeft: boolean; continuesRight: boolean };

/** Greedily stack overlapping reservations into lanes so none visually collide. */
function layoutRow(events: PropertyReservation[], monthStart: Date, lastIdx: number): { bars: PositionedBar[]; lanes: number } {
  const laneEnds: number[] = []; // last occupied day-index per lane
  const bars: PositionedBar[] = [];

  const sorted = [...events]
    .filter((e) => e.starts_on)
    .sort((a, b) => (a.starts_on ?? "").localeCompare(b.starts_on ?? ""));

  for (const ev of sorted) {
    const start = parseISO(ev.starts_on as string);
    const end = ev.ends_on ? parseISO(ev.ends_on) : start;

    const rawStart = differenceInCalendarDays(start, monthStart);
    const rawEnd = differenceInCalendarDays(end, monthStart);
    const startIdx = Math.max(0, rawStart);
    const endIdx = Math.min(lastIdx, rawEnd);
    if (endIdx < 0 || startIdx > lastIdx) continue;

    let lane = laneEnds.findIndex((occupiedUntil) => occupiedUntil < startIdx);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(endIdx);
    } else {
      laneEnds[lane] = endIdx;
    }

    bars.push({
      ...ev,
      startIdx,
      span: endIdx - startIdx + 1,
      lane,
      continuesLeft: rawStart < 0,
      continuesRight: rawEnd > lastIdx,
    });
  }

  return { bars, lanes: Math.max(1, laneEnds.length) };
}

function barClasses(status: PropertyReservation["status"]): string {
  if (status === "blocked") {
    return "bg-slate-200 text-slate-600 border border-slate-300 [background-image:repeating-linear-gradient(45deg,transparent,transparent_5px,rgba(100,116,139,0.18)_5px,rgba(100,116,139,0.18)_10px)]";
  }
  return "bg-teal-500 text-white shadow-sm";
}

export function MultiCalendar({ cursor }: { cursor: Date }) {
  const [selected, setSelected] = useState<Selected>(null);

  const monthStart = startOfMonth(cursor);
  const monthEnd = endOfMonth(cursor);
  const days = useMemo(() => eachDayOfInterval({ start: monthStart, end: monthEnd }), [monthStart, monthEnd]);
  const lastIdx = days.length - 1;
  const today = new Date();

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "calendars", format(monthStart, "yyyy-MM-dd"), format(monthEnd, "yyyy-MM-dd")],
    queryFn: () => apiGet<PropertyCalendar[]>("admin/schedule/calendars", {
      params: { from: format(monthStart, "yyyy-MM-dd"), to: format(monthEnd, "yyyy-MM-dd") },
    }),
  });

  const properties = data ?? [];
  const trackW = days.length * DAY_W;

  return (
    <>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <div style={{ minWidth: NAME_W + trackW }}>
          {/* Header: weekday + day number */}
          <div className="flex border-b bg-muted/40">
            <div
              className="sticky left-0 z-20 flex items-center bg-muted/40 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              style={{ width: NAME_W, minWidth: NAME_W }}
            >
              Property
            </div>
            {days.map((d) => {
              const isToday = isSameDay(d, today);
              return (
                <div
                  key={d.toISOString()}
                  className={cn(
                    "flex flex-col items-center justify-center py-1.5 text-center text-[10px] leading-tight",
                    isWeekend(d) && "bg-muted/50",
                    isToday && "bg-primary/10",
                  )}
                  style={{ width: DAY_W, minWidth: DAY_W }}
                >
                  <span className="uppercase text-muted-foreground">{format(d, "EEE")}</span>
                  <span className={cn("mt-0.5 text-sm font-semibold", isToday ? "text-primary" : "text-foreground")}>{format(d, "d")}</span>
                </div>
              );
            })}
          </div>

          {/* Rows */}
          {isLoading ? (
            <div className="p-8 text-center text-sm text-muted-foreground">Loading calendars…</div>
          ) : properties.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
              <CalendarCheck className="h-6 w-6" />
              <p>No active property calendars. Add an Airbnb or iCal feed under Integrations.</p>
            </div>
          ) : (
            properties.map((property) => {
              const { bars, lanes } = layoutRow(property.events, monthStart, lastIdx);
              const rowH = lanes * LANE_H + 10;
              return (
                <div key={property.id} className="flex border-b last:border-b-0">
                  {/* Sticky property label */}
                  <div
                    className="sticky left-0 z-10 flex flex-col justify-center gap-0.5 border-r bg-card px-3 py-2"
                    style={{ width: NAME_W, minWidth: NAME_W }}
                  >
                    <span className="flex items-center gap-1.5 text-sm font-semibold leading-tight">
                      <Home className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="truncate" title={property.name}>{property.name}</span>
                    </span>
                    {property.location ? (
                      <span className="flex items-center gap-1 truncate text-xs text-muted-foreground" title={property.location}>
                        <MapPin className="h-3 w-3 shrink-0" />{property.location}
                      </span>
                    ) : null}
                  </div>

                  {/* Reservation track */}
                  <div className="relative" style={{ width: trackW, height: rowH }}>
                    {/* day gridlines + weekend / today shading */}
                    <div className="absolute inset-0 flex">
                      {days.map((d) => (
                        <div
                          key={d.toISOString()}
                          className={cn(
                            "h-full border-r border-border/50",
                            isWeekend(d) && "bg-muted/30",
                            isSameDay(d, today) && "bg-primary/5",
                          )}
                          style={{ width: DAY_W, minWidth: DAY_W }}
                        />
                      ))}
                    </div>
                    {/* bars */}
                    {bars.map((bar) => (
                      <button
                        key={bar.id}
                        type="button"
                        onClick={() => setSelected({ property, reservation: bar })}
                        title={`${property.name} — ${bar.summary ?? "Reserved"}`}
                        className={cn(
                          "absolute flex items-center gap-1 overflow-hidden px-2 text-left text-[11px] font-medium transition hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-primary/50",
                          barClasses(bar.status),
                          bar.continuesLeft ? "rounded-l-none" : "rounded-l-full",
                          bar.continuesRight ? "rounded-r-none" : "rounded-r-full",
                        )}
                        style={{
                          left: bar.startIdx * DAY_W + 2,
                          width: bar.span * DAY_W - 4,
                          top: bar.lane * LANE_H + 5,
                          height: LANE_H - 4,
                        }}
                      >
                        <span className="truncate">{bar.summary ?? "Reserved"}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-full bg-teal-500" />Reservation</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-full border border-slate-300 bg-slate-200" />Blocked / not available</span>
        <span>Tip: click a reservation to see the listing and location.</span>
      </div>

      {/* Reservation detail */}
      <Sheet open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{selected?.reservation.summary ?? "Reservation"}</SheetTitle>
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
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
