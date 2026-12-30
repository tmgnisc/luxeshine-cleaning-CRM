"use client";

import { JobPhotoPanel } from "@/components/portal/job-photo-panel";
import { BookingStatusBadge } from "@/components/shared/status-badge";
import { LoadingCards } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { formatDate, formatDateTime, formatTime24 } from "@/lib/format";
import type { Booking } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Clock, LogIn, LogOut, MapPin, Phone } from "lucide-react";
import Link from "next/link";
import { use } from "react";
import { toast } from "sonner";

export default function CleanerJobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const { data: j, isLoading } = useQuery({ queryKey: ["cleaner", "job", id], queryFn: () => apiGet<Booking>(`cleaner/jobs/${id}`) });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["cleaner", "job", id] });
    qc.invalidateQueries({ queryKey: ["cleaner"] });
  };

  const act = useMutation({
    mutationFn: (action: "start" | "complete") => apiSend("post", `cleaner/jobs/${id}/${action}`),
    onSuccess: (_d, action) => { refresh(); toast.success(action === "start" ? "Checked in." : "Checked out."); },
    onError: (e: unknown) => toast.error(e instanceof ApiError ? e.message : "Action failed."),
  });

  const clock = useMutation({
    mutationFn: (action: "clock-in" | "clock-out") => apiSend("post", `cleaner/jobs/${id}/${action}`),
    onSuccess: (_d, action) => { refresh(); toast.success(action === "clock-in" ? "Clocked in." : "Clocked out."); },
    onError: (e: unknown) => toast.error(e instanceof ApiError ? e.message : "Action failed."),
  });

  if (isLoading || !j) return <LoadingCards count={1} />;

  const addr = j.address_snapshot;
  const addrLine = addr ? [addr.line1, addr.suburb ?? addr.area, addr.city, addr.postal_code].filter(Boolean).join(", ") : "";
  const mapsQuery = addr ? encodeURIComponent(addrLine) : "";

  const photos = j.photos ?? [];
  const beforePhotos = photos.filter((p) => p.type === "before");
  const afterPhotos = photos.filter((p) => p.type === "after");
  const isFinal = j.status === "completed" || j.status === "cancelled";
  const photosRequired = j.photos_required !== false;
  // The manual time log is available once the office has confirmed the job.
  const canClock = j.status === "confirmed" || j.status === "in_progress" || j.status === "completed";

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2"><Link href="/cleaner/jobs"><ArrowLeft className="h-4 w-4" /> Back to jobs</Link></Button>

      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">{j.service?.name}</h1><BookingStatusBadge status={j.status} /></div>
          <p className="text-sm text-muted-foreground">{formatDate(j.scheduled_date)} · {formatTime24(j.start_time)}–{formatTime24(j.end_time)}</p>
        </div>
      </div>

      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="text-base">Customer</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="font-medium">{j.customer?.name}</p>
          {j.customer?.phone ? (
            <a href={`tel:${j.customer.phone}`} className="flex items-center gap-2 text-primary"><Phone className="h-4 w-4" /> {j.customer.phone}</a>
          ) : null}
          {addr ? (
            <a href={`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2 text-primary">
              <MapPin className="mt-0.5 h-4 w-4" /> {addrLine}
            </a>
          ) : null}
          {j.customer_notes ? (
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Customer notes</p>
              <div className="rounded-xl bg-muted/50 p-3 text-muted-foreground">{j.customer_notes}</div>
            </div>
          ) : null}
          {(j.job_notes ?? j.internal_notes) ? (
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Job notes</p>
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-foreground">{j.job_notes ?? j.internal_notes}</div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Check-in / check-out times */}
      {(j.started_at || j.completed_at) ? (
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">Time on site</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {j.started_at ? (
              <div className="flex items-center gap-2"><LogIn className="h-4 w-4 text-muted-foreground" /><span className="text-muted-foreground">Checked in</span><span className="ml-auto font-medium">{formatDateTime(j.started_at)}</span></div>
            ) : null}
            {j.completed_at ? (
              <div className="flex items-center gap-2"><LogOut className="h-4 w-4 text-muted-foreground" /><span className="text-muted-foreground">Checked out</span><span className="ml-auto font-medium">{formatDateTime(j.completed_at)}</span></div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Manual time log — clock in/out, separate from the photo workflow */}
      {canClock ? (
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">Work time log</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="space-y-2">
              {j.work_started_at ? (
                <div className="flex items-center gap-2"><LogIn className="h-4 w-4 text-muted-foreground" /><span className="text-muted-foreground">Clocked in</span><span className="ml-auto font-medium">{formatDateTime(j.work_started_at)}</span></div>
              ) : null}
              {j.work_ended_at ? (
                <div className="flex items-center gap-2"><LogOut className="h-4 w-4 text-muted-foreground" /><span className="text-muted-foreground">Clocked out</span><span className="ml-auto font-medium">{formatDateTime(j.work_ended_at)}</span></div>
              ) : null}
            </div>
            {!j.work_started_at || j.work_ended_at ? (
              <Button className="w-full" variant={j.work_ended_at ? "outline" : "default"} disabled={clock.isPending} onClick={() => clock.mutate("clock-in")}>
                <LogIn className="h-4 w-4" /> {j.work_ended_at ? "Clock in again" : "Clock in"}
              </Button>
            ) : (
              <Button className="w-full" variant="outline" disabled={clock.isPending} onClick={() => clock.mutate("clock-out")}>
                <LogOut className="h-4 w-4" /> Clock out
              </Button>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Photos */}
      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base">Job photos {photosRequired ? null : <span className="text-xs font-normal text-muted-foreground">(optional for this job)</span>}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <JobPhotoPanel bookingId={j.id} type="before" photos={beforePhotos} disabled={isFinal} onChanged={refresh} />
          <JobPhotoPanel bookingId={j.id} type="after" photos={afterPhotos} disabled={isFinal} onChanged={refresh} />
        </CardContent>
      </Card>

      {/* Check-in */}
      {j.status === "confirmed" ? (
        <div className="space-y-2">
          <Button size="lg" className="w-full" disabled={(photosRequired && beforePhotos.length === 0) || act.isPending} onClick={() => act.mutate("start")}>
            <LogIn className="h-4 w-4" /> Check in &amp; start job
          </Button>
          {photosRequired && beforePhotos.length === 0 ? (
            <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5" /> Add at least one before photo to check in.</p>
          ) : null}
        </div>
      ) : null}

      {/* Check-out */}
      {j.status === "in_progress" ? (
        <div className="space-y-2">
          <Button size="lg" className="w-full" disabled={(photosRequired && afterPhotos.length === 0) || act.isPending} onClick={() => act.mutate("complete")}>
            <LogOut className="h-4 w-4" /> Check out &amp; complete job
          </Button>
          {photosRequired && afterPhotos.length === 0 ? (
            <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5" /> Add at least one after photo to check out.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
