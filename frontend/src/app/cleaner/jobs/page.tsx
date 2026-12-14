"use client";

import { BookingMonthCalendar, monthGridRange } from "@/components/admin/booking-month-calendar";
import { BookingTimeGrid } from "@/components/admin/booking-time-grid";
import { BookingStatusBadge } from "@/components/shared/status-badge";
import { Pagination } from "@/components/shared/pagination";
import { EmptyState, LoadingRows } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiGetPage } from "@/lib/api";
import { formatDate, formatTime24 } from "@/lib/format";
import type { Booking } from "@/lib/types";
import { useQuery } from "@tanstack/react-query";
import { addDays, addMonths, addWeeks, eachDayOfInterval, endOfWeek, format, startOfWeek } from "date-fns";
import { CalendarClock, CalendarDays, ChevronLeft, ChevronRight, List } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

export default function CleanerJobsPage() {
  const router = useRouter();
  const [view, setView] = useState<"calendar" | "list">("calendar");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">My jobs</h1>
        <div className="inline-flex rounded-lg border p-0.5">
          <Button variant={view === "calendar" ? "default" : "ghost"} size="sm" className="gap-1.5" onClick={() => setView("calendar")}>
            <CalendarDays className="h-4 w-4" /> Calendar
          </Button>
          <Button variant={view === "list" ? "default" : "ghost"} size="sm" className="gap-1.5" onClick={() => setView("list")}>
            <List className="h-4 w-4" /> List
          </Button>
        </div>
      </div>

      {view === "calendar" ? (
        <CalendarView onOpen={(id) => router.push(`/cleaner/jobs/${id}`)} />
      ) : (
        <ListView />
      )}
    </div>
  );
}

function CalendarView({ onOpen }: { onOpen: (id: number) => void }) {
  const [cursor, setCursor] = useState(new Date());
  const [mode, setMode] = useState<"month" | "week" | "day">("month");

  const range = useMemo(() => {
    if (mode === "week") return { from: format(startOfWeek(cursor, { weekStartsOn: 1 }), "yyyy-MM-dd"), to: format(endOfWeek(cursor, { weekStartsOn: 1 }), "yyyy-MM-dd") };
    if (mode === "day") { const d = format(cursor, "yyyy-MM-dd"); return { from: d, to: d }; }
    const g = monthGridRange(cursor);
    return { from: g.from, to: g.to };
  }, [mode, cursor]);

  const gridDays = useMemo(() => {
    if (mode === "week") return eachDayOfInterval({ start: startOfWeek(cursor, { weekStartsOn: 1 }), end: endOfWeek(cursor, { weekStartsOn: 1 }) });
    if (mode === "day") return [cursor];
    return [];
  }, [mode, cursor]);

  const step = (dir: 1 | -1) => setCursor((c) => (mode === "month" ? addMonths(c, dir) : mode === "week" ? addWeeks(c, dir) : addDays(c, dir)));

  const params = { per_page: 100, sort: "scheduled_date", date_from: range.from, date_to: range.to };
  const { data, isLoading } = useQuery({
    queryKey: ["cleaner", "jobs", "calendar", range.from, range.to],
    queryFn: () => apiGetPage<Booking>("cleaner/jobs", { params }),
  });

  const byDate = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const job of data?.data ?? []) {
      if (!job.scheduled_date) continue;
      const list = map.get(job.scheduled_date) ?? [];
      list.push(job);
      map.set(job.scheduled_date, list);
    }
    return map;
  }, [data]);

  const label = mode === "day"
    ? format(cursor, "EEE, d MMM yyyy")
    : mode === "week"
      ? `${format(startOfWeek(cursor, { weekStartsOn: 1 }), "d MMM")} – ${format(endOfWeek(cursor, { weekStartsOn: 1 }), "d MMM")}`
      : format(cursor, "MMMM yyyy");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border p-0.5">
          {(["month", "week", "day"] as const).map((m) => (
            <Button key={m} variant={mode === m ? "default" : "ghost"} size="sm" className="capitalize" onClick={() => setMode(m)}>{m}</Button>
          ))}
        </div>
        <Button variant="outline" size="icon" onClick={() => step(-1)}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="min-w-36 text-center text-sm font-medium">{label}</span>
        <Button variant="outline" size="icon" onClick={() => step(1)}><ChevronRight className="h-4 w-4" /></Button>
        <Button variant="ghost" size="sm" onClick={() => setCursor(new Date())}>Today</Button>
      </div>

      {isLoading ? (
        <LoadingRows />
      ) : mode === "month" ? (
        <BookingMonthCalendar cursor={cursor} byDate={byDate} onBookingClick={onOpen} time24 />
      ) : (
        <BookingTimeGrid days={gridDays} byDate={byDate} onBookingClick={onOpen} time24 />
      )}
    </div>
  );
}

function ListView() {
  const [page, setPage] = useState(1);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const params = { page, per_page: 20, sort: "-scheduled_date", ...(from ? { date_from: from } : {}), ...(to ? { date_to: to } : {}) };
  const { data, isLoading } = useQuery({ queryKey: ["cleaner", "jobs", params], queryFn: () => apiGetPage<Booking>("cleaner/jobs", { params }) });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1"><label className="text-xs text-muted-foreground">From</label><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className="w-40" /></div>
        <div className="space-y-1"><label className="text-xs text-muted-foreground">To</label><Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className="w-40" /></div>
      </div>

      {isLoading ? (
        <LoadingRows />
      ) : data && data.data.length === 0 ? (
        <EmptyState title="No jobs found" icon={CalendarClock} />
      ) : (
        <div className="space-y-3">
          {data?.data.map((j) => (
            <Link key={j.id} href={`/cleaner/jobs/${j.id}`}>
              <Card className="rounded-2xl transition-shadow hover:shadow-sm">
                <CardContent className="flex items-center justify-between gap-4 p-5">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold">{j.service?.name}</p>
                      <BookingStatusBadge status={j.status} />
                    </div>
                    <p className="text-sm text-muted-foreground">{formatDate(j.scheduled_date)} at {formatTime24(j.start_time)} · {j.customer?.name}</p>
                  </div>
                  <span className="text-sm text-muted-foreground">{j.address_snapshot?.suburb ?? j.address_snapshot?.area}</span>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
      <Pagination meta={data?.meta} onPage={setPage} />
    </div>
  );
}
