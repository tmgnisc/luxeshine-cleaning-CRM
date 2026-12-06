"use client";

import { PageHeader } from "@/components/shared/page-header";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { StarRating } from "@/components/shared/star-rating";
import { StatCard } from "@/components/shared/stat-card";
import { LoadingCards } from "@/components/shared/states";
import { VerificationBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CleanerFormDialog } from "@/components/admin/cleaner-form-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { DAY_LABELS } from "@/lib/status";
import type { Cleaner, Service, TimeOff, WorkingHour } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Briefcase, CalendarOff, Pencil, Plus, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { use, useState } from "react";
import { toast } from "sonner";

interface CleanerDetail {
  cleaner: Cleaner;
  upcoming_jobs: Array<{ id: number; reference: string; scheduled_date: string; start_time: string; service: string; customer: string; status: string }>;
  recent_reviews: Array<{ id: number; rating: number; comment: string; created_at: string }>;
}

export default function StaffDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [editing, setEditing] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ["admin", "cleaner", id], queryFn: () => apiGet<CleanerDetail>(`admin/cleaners/${id}`) });

  if (isLoading || !data) return <div className="space-y-4"><PageHeader title="Cleaner" /><LoadingCards /></div>;
  const c = data.cleaner;

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2"><Link href="/admin/staff"><ArrowLeft className="h-4 w-4" /> Back to staff</Link></Button>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <PersonAvatar name={c.name} src={c.avatar_url} className="h-16 w-16 text-lg" />
        <div className="flex-1">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold">{c.name}</h1>
            <VerificationBadge status={c.verification_status} />
          </div>
          <p className="text-sm text-muted-foreground">{c.email} · {c.phone} · joined {formatDate(c.joined_at)}</p>
          {c.bio ? <p className="mt-2 max-w-2xl text-sm">{c.bio}</p> : null}
        </div>
        <Button variant="outline" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /> Edit</Button>
      </div>

      <CleanerFormDialog open={editing} onOpenChange={setEditing} cleaner={c} />


      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Completed jobs" value={c.completed_jobs_count} icon={Briefcase} accent="teal" />
        <StatCard label="Rating" value={`★ ${c.rating_avg}`} hint={`${c.rating_count} reviews`} icon={Star} accent="amber" />
        <StatCard label="Availability" value={c.is_available ? "Available" : "Unavailable"} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">Skills</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {(c.skills as Service[])?.map((s) => <Badge key={s.id} variant="secondary">{s.name}</Badge>)}
            {(!c.skills || c.skills.length === 0) && <p className="text-sm text-muted-foreground">No skills assigned.</p>}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">Working hours</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            {(c.working_hours as WorkingHour[])?.sort((a, b) => a.day_of_week - b.day_of_week).map((h) => (
              <div key={h.day_of_week} className="flex justify-between">
                <span className="text-muted-foreground">{DAY_LABELS[h.day_of_week]}</span>
                <span>{h.is_off ? "Off" : `${h.start_time}–${h.end_time}`}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <TimeOffCard cleanerId={c.id} timeOff={(c.time_off as TimeOff[]) ?? []} queryId={id} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">Upcoming jobs</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {data.upcoming_jobs.length === 0 ? <p className="text-sm text-muted-foreground">No upcoming jobs.</p> : data.upcoming_jobs.map((j) => (
              <div key={j.id} className="flex items-center justify-between rounded-xl border px-3 py-2 text-sm">
                <span>{j.reference} · {j.service}</span>
                <span className="text-muted-foreground">{formatDate(j.scheduled_date)} {j.start_time}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">Recent reviews</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {data.recent_reviews.length === 0 ? <p className="text-sm text-muted-foreground">No reviews yet.</p> : data.recent_reviews.map((r) => (
              <div key={r.id} className="rounded-xl border px-3 py-2">
                <StarRating value={r.rating} size={14} />
                <p className="mt-1 text-sm text-muted-foreground">{r.comment}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

const TIME_OFF_STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  approved: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  rejected: "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300",
  cancelled: "bg-muted text-muted-foreground",
};

/**
 * Lists a cleaner's booked time off and lets the office add a new block (added
 * on the cleaner's behalf, it is approved immediately and blocks the schedule)
 * or remove an existing one.
 */
function TimeOffCard({ cleanerId, timeOff, queryId }: { cleanerId: number; timeOff: TimeOff[]; queryId: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["admin", "cleaner", queryId] });
    qc.invalidateQueries({ queryKey: ["admin", "time-off"] });
    qc.invalidateQueries({ queryKey: ["admin", "cleaners"] });
  };

  const add = useMutation({
    mutationFn: () => apiSend("post", `admin/cleaners/${cleanerId}/time-off`, { start_date: start, end_date: end, reason: reason || undefined }),
    onSuccess: () => {
      toast.success("Time off added.");
      setOpen(false);
      setStart(""); setEnd(""); setReason("");
      invalidate();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not add time off."),
  });

  const remove = useMutation({
    mutationFn: (id: number) => apiSend("delete", `admin/time-off/${id}`),
    onSuccess: () => { toast.success("Time off removed."); invalidate(); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not remove time off."),
  });

  const rows = [...timeOff].sort((a, b) => (a.start_date < b.start_date ? 1 : -1));

  return (
    <Card className="rounded-2xl">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base"><CalendarOff className="h-4 w-4" /> Time off</CardTitle>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" variant="outline"><Plus className="h-3.5 w-3.5" /> Add time off</Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader><DialogTitle>Add time off</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="to-start">Start date</Label>
                <Input id="to-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="to-end">End date</Label>
                <Input id="to-end" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="to-reason">Reason (optional)</Label>
                <Input id="to-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Annual leave" />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={!start || !end || add.isPending} onClick={() => add.mutate()}>{add.isPending ? "Saving…" : "Add"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent className="space-y-2">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No time off booked.</p>
        ) : rows.map((t) => (
          <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm">
            <div className="min-w-0">
              <span className="font-medium">{formatDate(t.start_date)} – {formatDate(t.end_date)}</span>
              {t.reason ? <span className="text-muted-foreground"> · {t.reason}</span> : null}
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${TIME_OFF_STATUS_STYLE[t.status ?? "approved"] ?? ""}`}>{t.status ?? "approved"}</span>
              <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" disabled={remove.isPending} onClick={() => remove.mutate(t.id)}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
