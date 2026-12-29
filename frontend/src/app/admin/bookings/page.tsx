"use client";

import { AssignCleanerDialog } from "@/components/admin/assign-cleaner-dialog";
import { BookingDetailSheet } from "@/components/admin/booking-detail-sheet";
import { BookingDuplicateDialog } from "@/components/admin/booking-duplicate-dialog";
import { BookingFormDialog } from "@/components/admin/booking-form-dialog";
import { BookingMonthCalendar, monthGridRange, QuoteTag } from "@/components/admin/booking-month-calendar";
import { BookingTimeGrid } from "@/components/admin/booking-time-grid";
import { RescheduleRequestsTab } from "@/components/admin/reschedule-requests-tab";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { LoadingRows, EmptyState, ErrorState } from "@/components/shared/states";
import { BulkActionBar } from "@/components/shared/bulk-action-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBulkSelect } from "@/hooks/use-bulk-select";
import { useCurrency } from "@/hooks/use-settings";
import { apiGet, apiGetPage, apiSend } from "@/lib/api";
import { formatDate, formatTime } from "@/lib/format";
import { BOOKING_STATUS, NEXT_STATUSES } from "@/lib/status";
import type { Booking, BookingStatus, BookingType, BulkDeleteResult, ScheduleDay } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { addDays, addMonths, addWeeks, eachDayOfInterval, endOfWeek, startOfWeek } from "date-fns";
import { format } from "date-fns";
import { CalendarClock, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, ClipboardCheck, Copy, Download, Eye, List, Trash2, UserPlus } from "lucide-react";
import { Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

const STATUS_KEYS: BookingStatus[] = ["pending", "confirmed", "in_progress", "completed", "cancelled"];

export default function AdminBookingsPage() {
  // useSearchParams() must sit under a Suspense boundary (Next.js App Router).
  return (
    <Suspense fallback={null}>
      <BookingsView />
    </Suspense>
  );
}

function BookingsView() {
  const qc = useQueryClient();
  const currency = useCurrency();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [unassigned, setUnassigned] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [newType, setNewType] = useState<BookingType>("work");
  const [newDate, setNewDate] = useState<string | undefined>(undefined);
  const [view, setView] = useState<"calendar" | "table" | "reschedule">("calendar");
  const [calMode, setCalMode] = useState<"month" | "week" | "day">("month");
  const [typeFilter, setTypeFilter] = useState<"all" | BookingType>("all");
  const [cursor, setCursor] = useState(new Date());
  const [detailId, setDetailId] = useState<number | null>(null);
  const [assignFor, setAssignFor] = useState<Booking | null>(null);
  const [duplicateFor, setDuplicateFor] = useState<Booking | null>(null);

  // Open a booking directly from a link that carries its id: the email
  // "Open in admin" button (via the /admin/bookings/[id] redirect) and the
  // global search both land here as /admin/bookings?focus=<id>. The sheet
  // fetches the booking by id, so it works even when the row isn't on this
  // page. Strip the param afterwards so closing the sheet and refreshing
  // behave normally.
  useEffect(() => {
    const focus = Number(searchParams.get("focus"));
    if (focus) {
      setDetailId(focus);
      router.replace("/admin/bookings");
    }
  }, [searchParams, router]);

  const params = {
    page,
    per_page: 15,
    ...(status !== "all" ? { status } : {}),
    ...(search ? { search } : {}),
    ...(unassigned ? { unassigned: true } : {}),
    ...(typeFilter !== "all" ? { booking_type: typeFilter } : {}),
  };

  const list = useQuery({
    queryKey: ["admin", "bookings", params],
    queryFn: () => apiGetPage<Booking>("admin/bookings", { params }),
    enabled: view === "table",
  });

  // Calendar view: same data source as the schedule, filtered client-side.
  // The fetched range widens to cover whichever sub-view (month/week/day) is shown.
  const calRange = useMemo(() => {
    if (calMode === "week") {
      return { from: format(startOfWeek(cursor, { weekStartsOn: 1 }), "yyyy-MM-dd"), to: format(endOfWeek(cursor, { weekStartsOn: 1 }), "yyyy-MM-dd") };
    }
    if (calMode === "day") {
      const d = format(cursor, "yyyy-MM-dd");
      return { from: d, to: d };
    }
    const g = monthGridRange(cursor);
    return { from: g.from, to: g.to };
  }, [calMode, cursor]);

  const gridDays = useMemo(() => {
    if (calMode === "week") return eachDayOfInterval({ start: startOfWeek(cursor, { weekStartsOn: 1 }), end: endOfWeek(cursor, { weekStartsOn: 1 }) });
    if (calMode === "day") return [cursor];
    return [];
  }, [calMode, cursor]);

  const stepCalendar = (dir: 1 | -1) => {
    setCursor((c) => (calMode === "month" ? addMonths(c, dir) : calMode === "week" ? addWeeks(c, dir) : addDays(c, dir)));
  };

  const month = useQuery({
    queryKey: ["admin", "schedule", calRange.from, calRange.to],
    queryFn: () => apiGet<ScheduleDay[]>("admin/schedule", { params: { from: calRange.from, to: calRange.to } }),
    enabled: view === "calendar",
  });
  const byDate = useMemo(() => {
    const term = search.trim().toLowerCase();
    const map = new Map<string, Booking[]>();
    month.data?.forEach((d) => {
      const items = d.bookings.filter((b) =>
        (status === "all" || b.status === status)
        && (typeFilter === "all" || (b.booking_type ?? "work") === typeFilter)
        && (!unassigned || (!b.cleaner_id && !(b.cleaners?.length)))
        && (!term || b.reference.toLowerCase().includes(term) || (b.customer?.name ?? "").toLowerCase().includes(term)));
      if (items.length) map.set(d.date, items);
    });
    return map;
  }, [month.data, status, typeFilter, unassigned, search]);

  const reschedule = useMutation({
    mutationFn: ({ id, date }: { id: number; date: string }) => apiSend("patch", `admin/bookings/${id}`, { scheduled_date: date }),
    onSuccess: (_r, v) => {
      toast.success(`Job moved to ${formatDate(v.date, "d MMM yyyy")}.`);
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not move this job."),
  });

  const moveJob = useMutation({
    mutationFn: ({ id, date, startTime }: { id: number; date: string; startTime: string }) =>
      apiSend("patch", `admin/bookings/${id}`, { scheduled_date: date, start_time: startTime }),
    onSuccess: () => {
      toast.success("Job rescheduled.");
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not move this job."),
  });

  const resizeJob = useMutation({
    mutationFn: ({ id, hours }: { id: number; hours: number }) => apiSend("patch", `admin/bookings/${id}`, { duration_hours: hours }),
    onSuccess: () => {
      toast.success("Job duration updated.");
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not update the duration."),
  });

  const openNew = (type: BookingType, date?: string) => { setNewType(type); setNewDate(date); setShowNew(true); };

  const statusCounts = useQuery({
    queryKey: ["admin", "status-counts"],
    queryFn: () => apiGet<Record<string, number>>("admin/bookings/status-counts"),
  });

  const rescheduleCount = useQuery({
    queryKey: ["admin", "reschedule-requests", "count"],
    queryFn: () => apiGetPage<Booking>("admin/bookings", { params: { reschedule_status: "pending", per_page: 1 } }),
  });
  const pendingReschedules = rescheduleCount.data?.meta?.total ?? 0;

  const changeStatus = useMutation({
    mutationFn: ({ id, next }: { id: number; next: BookingStatus }) =>
      apiSend("patch", `admin/bookings/${id}/status`, {
        status: next,
        cancellation_reason: next === "cancelled" ? "Cancelled by admin" : undefined,
      }),
    onSuccess: () => {
      toast.success("Status updated.");
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "status-counts"] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Transition not allowed."),
  });

  const togglePaid = useMutation({
    mutationFn: (id: number) => apiSend("patch", `admin/bookings/${id}/paid`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "bookings"] }),
  });

  const remove = useMutation({
    mutationFn: (id: number) => apiSend("delete", `admin/bookings/${id}`),
    onSuccess: () => {
      toast.success("Booking deleted.");
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
    },
  });

  const rows = list.data?.data ?? [];
  const bulk = useBulkSelect(rows.map((b) => b.id));

  const bulkDelete = useMutation({
    mutationFn: () => apiSend<BulkDeleteResult>("post", "admin/bookings/bulk-delete", { ids: bulk.ids }),
    onSuccess: (res) => {
      toast.success(`Deleted ${res.deleted} booking${res.deleted === 1 ? "" : "s"}.`);
      bulk.clear();
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "status-counts"] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not delete selection."),
  });

  const exportCsv = () => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([k]) => !["page", "per_page"].includes(k)).map(([k, v]) => [k, String(v)]),
    );
    window.open(`/bff/admin/bookings/export?${qs.toString()}`, "_blank");
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bookings"
        subtitle={view === "calendar"
          ? (calMode === "day"
            ? format(cursor, "EEEE, d MMMM yyyy")
            : calMode === "week"
              ? `${format(startOfWeek(cursor, { weekStartsOn: 1 }), "d MMM")} – ${format(endOfWeek(cursor, { weekStartsOn: 1 }), "d MMM yyyy")}`
              : format(cursor, "MMMM yyyy"))
          : list.data ? `${list.data.data.length} of ${list.data.meta.total} bookings shown` : "Manage all bookings"}
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
              {([["calendar", "Calendar", CalendarDays], ["table", "List", List], ["reschedule", "Reschedules", CalendarClock]] as const).map(([v, label, Icon]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={cn("flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition", view === v ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                >
                  <Icon className="h-4 w-4" />{label}
                  {v === "reschedule" && pendingReschedules > 0 ? (
                    <span className={cn("rounded-full px-1.5 text-[11px] font-semibold", view === v ? "bg-primary-foreground/20" : "bg-amber-100 text-amber-800")}>{pendingReschedules}</span>
                  ) : null}
                </button>
              ))}
            </div>
            {view === "calendar" ? (
              <>
                <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
                  {(["month", "week", "day"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCalMode(m)}
                      className={cn("rounded-md px-2.5 py-1.5 text-sm font-medium capitalize transition", calMode === m ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <Button variant="outline" size="icon" onClick={() => stepCalendar(-1)}><ChevronLeft className="h-4 w-4" /></Button>
                <Button variant="outline" size="sm" onClick={() => setCursor(new Date())}>Today</Button>
                <Button variant="outline" size="icon" onClick={() => stepCalendar(1)}><ChevronRight className="h-4 w-4" /></Button>
              </>
            ) : view === "table" ? (
              <Button variant="outline" onClick={exportCsv}>
                <Download className="h-4 w-4" /> Export CSV
              </Button>
            ) : null}
            <Button variant="outline" className="border-violet-300 text-violet-700 hover:bg-violet-50" onClick={() => openNew("quote")}>
              <ClipboardCheck className="h-4 w-4" /> Quote visit
            </Button>
            <Button onClick={() => openNew("work")}>
              <CalendarPlus className="h-4 w-4" /> New booking
            </Button>
          </div>
        }
      />

      {view !== "reschedule" ? (
      <>
      {/* Status chips */}
      <div className="flex flex-wrap gap-2">
        <Chip active={status === "all"} onClick={() => { setStatus("all"); setPage(1); }}>
          All {statusCounts.data ? `(${statusCounts.data.total ?? 0})` : ""}
        </Chip>
        {STATUS_KEYS.map((k) => (
          <Chip key={k} active={status === k} onClick={() => { setStatus(k); setPage(1); }} className={BOOKING_STATUS[k].className}>
            {BOOKING_STATUS[k].label} {statusCounts.data ? `(${statusCounts.data[k] ?? 0})` : ""}
          </Chip>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border bg-card p-0.5 text-sm">
          {([["all", "All types"], ["work", "Work"], ["quote", "Quote visits"]] as const).map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => { setTypeFilter(v); setPage(1); }}
              className={cn("rounded-md px-3 py-1 font-medium transition", typeFilter === v ? (v === "quote" ? "bg-violet-600 text-white" : "bg-primary text-primary-foreground") : "text-muted-foreground hover:text-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
        <Input
          placeholder="Search by reference or customer…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="max-w-xs"
        />
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Switch checked={unassigned} onCheckedChange={(v) => { setUnassigned(v); setPage(1); }} />
          Unassigned only
        </label>
      </div>
      </>
      ) : null}

      {view === "reschedule" ? (
        <RescheduleRequestsTab onOpenBooking={setDetailId} />
      ) : view === "calendar" ? (
        calMode === "month" ? (
          <BookingMonthCalendar
            cursor={cursor}
            byDate={byDate}
            onBookingClick={setDetailId}
            onCreate={(date) => openNew("work", date)}
            onReschedule={(id, date) => reschedule.mutate({ id, date })}
            time24
          />
        ) : (
          <BookingTimeGrid
            days={gridDays}
            byDate={byDate}
            onBookingClick={setDetailId}
            onMove={(id, date, startTime) => moveJob.mutate({ id, date, startTime })}
            onResize={(id, hours) => resizeJob.mutate({ id, hours })}
            onCreate={(date) => openNew("work", date)}
            time24
          />
        )
      ) : list.isLoading ? (
        <LoadingRows />
      ) : list.isError ? (
        <ErrorState onRetry={() => list.refetch()} />
      ) : list.data && list.data.data.length === 0 ? (
        <EmptyState title="No bookings found" description="Try adjusting your filters, or create a new booking." icon={CalendarPlus} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={bulk.allOnPageSelected ? true : bulk.someOnPageSelected ? "indeterminate" : false}
                    onCheckedChange={() => bulk.toggleAll()}
                    aria-label="Select all"
                  />
                </TableHead>
                <TableHead>Reference</TableHead>
                <TableHead>Date &amp; time</TableHead>
                <TableHead>Service</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Cleaner</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Paid</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data!.data.map((b) => (
                <TableRow key={b.id} data-state={bulk.isSelected(b.id) ? "selected" : undefined}>
                  <TableCell>
                    <Checkbox
                      checked={bulk.isSelected(b.id)}
                      onCheckedChange={() => bulk.toggle(b.id)}
                      aria-label={`Select ${b.reference}`}
                    />
                  </TableCell>
                  <TableCell className="font-medium">
                    {b.reference}
                    {b.booking_type === "quote" ? <QuoteTag className="ml-1.5" /> : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDate(b.scheduled_date)}
                    <span className="block text-xs text-muted-foreground">
                      {formatTime(b.start_time)} · {b.duration_hours}h
                    </span>
                  </TableCell>
                  <TableCell>
                    {b.service?.name}
                    {b.services && b.services.length > 1 ? <span className="ml-1 text-xs text-muted-foreground">+{b.services.length - 1}</span> : null}
                  </TableCell>
                  <TableCell>{b.customer?.name}</TableCell>
                  <TableCell>
                    <button
                      onClick={() => setAssignFor(b)}
                      className={cn("text-left text-sm hover:underline", !b.cleaner && "text-primary")}
                    >
                      {b.cleaners && b.cleaners.length > 0
                        ? b.cleaners.length === 1
                          ? b.cleaners[0].name
                          : `${b.cleaners[0].name} +${b.cleaners.length - 1}`
                        : (b.cleaner?.name ?? "Assign…")}
                    </button>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{currency(b.total_price)}</TableCell>
                  <TableCell>
                    <StatusSelect
                      status={b.status}
                      onChange={(next) => changeStatus.mutate({ id: b.id, next })}
                    />
                  </TableCell>
                  <TableCell>
                    <Switch checked={b.is_paid} onCheckedChange={() => togglePaid.mutate(b.id)} />
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" onClick={() => setDetailId(b.id)}>
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" onClick={() => setAssignFor(b)}>
                        <UserPlus className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" title="Duplicate booking" onClick={() => setDuplicateFor(b)}>
                        <Copy className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => {
                          if (confirm(`Delete booking ${b.reference}?`)) remove.mutate(b.id);
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {view === "table" ? <Pagination meta={list.data?.meta} onPage={setPage} /> : null}

      <BulkActionBar
        count={bulk.count}
        noun="booking"
        loading={bulkDelete.isPending}
        onClear={bulk.clear}
        onDelete={() => bulkDelete.mutate()}
      />

      <BookingFormDialog open={showNew} onOpenChange={setShowNew} initialType={newType} initialDate={newDate} />
      <BookingDetailSheet bookingId={detailId} open={detailId !== null} onOpenChange={(o) => !o && setDetailId(null)} />
      <AssignCleanerDialog booking={assignFor} open={assignFor !== null} onOpenChange={(o) => !o && setAssignFor(null)} />
      <BookingDuplicateDialog booking={duplicateFor} open={duplicateFor !== null} onOpenChange={(o) => !o && setDuplicateFor(null)} />
    </div>
  );
}

function StatusSelect({ status, onChange }: { status: BookingStatus; onChange: (next: BookingStatus) => void }) {
  const options = NEXT_STATUSES[status];
  if (options.length === 0) {
    return <Badge variant="outline" className={BOOKING_STATUS[status].className}>{BOOKING_STATUS[status].label}</Badge>;
  }
  return (
    <Select value={status} onValueChange={(v) => onChange(v as BookingStatus)}>
      <SelectTrigger className="h-8 w-[140px]">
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

function Chip({ active, onClick, children, className }: { active: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : cn("border-border bg-card text-foreground hover:bg-muted", className),
      )}
    >
      {children}
    </button>
  );
}
