"use client";

import { AvatarUploader } from "@/components/portal/avatar-uploader";
import { BookingStatusBadge } from "@/components/shared/status-badge";
import { StatCard } from "@/components/shared/stat-card";
import { LoadingCards } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { formatTime24 } from "@/lib/format";
import type { Booking } from "@/lib/types";
import { useAuth } from "@/providers/auth-provider";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, LogIn, LogOut, Star } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

interface AttendanceState {
  status: "out" | "in" | "done";
  clock_in_at: string | null;
  clock_out_at: string | null;
}

interface CleanerDashboard {
  is_available: boolean;
  rating_avg: number;
  rating_count: number;
  completed_jobs_count: number;
  today_jobs_count: number;
  tomorrow_jobs_count: number;
  upcoming_count: number;
  today_jobs: Booking[];
  tomorrow_jobs: Booking[];
  attendance: AttendanceState;
}

function clockTime(iso: string | null): string {
  return iso ? formatTime24(new Date(iso).toTimeString().slice(0, 5)) : "—";
}

export default function CleanerDashboardPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["cleaner", "dashboard"], queryFn: () => apiGet<CleanerDashboard>("cleaner/dashboard") });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["cleaner", "dashboard"] });

  const toggle = useMutation({
    mutationFn: (value: boolean) => apiSend("put", "cleaner/availability", { is_available: value }),
    onSuccess: () => { invalidate(); toast.success("Availability updated."); },
  });

  const act = useMutation({
    mutationFn: ({ id, action }: { id: number; action: "start" | "complete" }) => apiSend("post", `cleaner/jobs/${id}/${action}`),
    onSuccess: () => { invalidate(); toast.success("Job updated."); },
    onError: (e: unknown) => toast.error(e instanceof ApiError ? e.message : "Action failed."),
  });

  const attend = useMutation({
    mutationFn: (action: "clock-in" | "clock-out") => apiSend("post", `cleaner/attendance/${action}`),
    onSuccess: (_r, action) => { invalidate(); toast.success(action === "clock-in" ? "Clocked in for today." : "Clocked out. See you tomorrow!"); },
    onError: (e: unknown) => toast.error(e instanceof ApiError ? e.message : "Could not update attendance."),
  });

  if (isLoading || !data) return <div className="space-y-4"><LoadingCards count={3} /></div>;

  const att = data.attendance;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <AvatarUploader />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Hi {user?.name?.split(" ")[0]} 👋</h1>
            <p className="text-sm text-muted-foreground">Here are your jobs for today. Tap your photo to update it.</p>
          </div>
        </div>
        <label className="flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm">
          <Switch checked={data.is_available} onCheckedChange={(v) => toggle.mutate(v)} />
          {data.is_available ? "Available for work" : "Unavailable"}
        </label>
      </div>

      {/* Daily attendance — one shift per day */}
      <Card className="rounded-2xl">
        <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <p className="font-medium">
              {att.status === "out" ? "You haven't clocked in today." : att.status === "in" ? "You're clocked in." : "Shift finished for today."}
            </p>
            <p className="text-muted-foreground">
              {att.clock_in_at ? `In ${clockTime(att.clock_in_at)}` : "Clock in when you start your day"}
              {att.clock_out_at ? ` · Out ${clockTime(att.clock_out_at)}` : ""}
            </p>
          </div>
          <div>
            {att.status === "out" ? (
              <Button onClick={() => attend.mutate("clock-in")} disabled={attend.isPending}><LogIn className="h-4 w-4" /> Clock in</Button>
            ) : att.status === "in" ? (
              <Button variant="outline" onClick={() => attend.mutate("clock-out")} disabled={attend.isPending}><LogOut className="h-4 w-4" /> Clock out</Button>
            ) : (
              <span className="text-sm font-medium text-emerald-600">✓ Done for today</span>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard label="Today's jobs" value={data.today_jobs_count} icon={Briefcase} accent="blue" />
        <StatCard label="Tomorrow's jobs" value={data.tomorrow_jobs_count} icon={Briefcase} accent="violet" />
        <StatCard label="Completed jobs" value={data.completed_jobs_count} icon={Briefcase} accent="teal" />
        <StatCard label="Rating" value={`★ ${data.rating_avg}`} hint={`${data.rating_count} reviews`} icon={Star} accent="amber" />
      </div>

      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="text-base">Today&apos;s schedule</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {data.today_jobs.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No jobs scheduled today. Enjoy your day!</p>
          ) : (
            data.today_jobs.map((j) => (
              <div key={j.id} className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{formatTime24(j.start_time)}</span>
                    <span className="font-medium">{j.service?.name}</span>
                    <BookingStatusBadge status={j.status} />
                  </div>
                  <p className="text-sm text-muted-foreground">{j.customer?.name} · {j.address_snapshot?.suburb ?? j.address_snapshot?.area}</p>
                </div>
                <div className="flex gap-2">
                  <Button asChild variant="outline" size="sm"><Link href={`/cleaner/jobs/${j.id}`}>Details</Link></Button>
                  {j.status === "confirmed" ? <Button size="sm" onClick={() => act.mutate({ id: j.id, action: "start" })}>Start job</Button> : null}
                  {j.status === "in_progress" ? <Button size="sm" onClick={() => act.mutate({ id: j.id, action: "complete" })}>Complete</Button> : null}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="text-base">Tomorrow&apos;s schedule</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {data.tomorrow_jobs.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nothing booked for tomorrow yet.</p>
          ) : (
            data.tomorrow_jobs.map((j) => (
              <div key={j.id} className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{formatTime24(j.start_time)}</span>
                    <span className="font-medium">{j.service?.name}</span>
                    <BookingStatusBadge status={j.status} />
                  </div>
                  <p className="text-sm text-muted-foreground">{j.customer?.name} · {j.address_snapshot?.suburb ?? j.address_snapshot?.area}</p>
                </div>
                <Button asChild variant="outline" size="sm"><Link href={`/cleaner/jobs/${j.id}`}>Details</Link></Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
