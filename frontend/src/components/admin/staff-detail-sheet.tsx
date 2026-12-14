"use client";

import { PersonAvatar } from "@/components/shared/person-avatar";
import { LoadingCards } from "@/components/shared/states";
import { VerificationBadge } from "@/components/shared/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { apiGet } from "@/lib/api";
import { formatDate, formatTime24 } from "@/lib/format";
import { DAY_LABELS } from "@/lib/status";
import type { Cleaner, Service, WorkingHour } from "@/lib/types";
import { useQuery } from "@tanstack/react-query";
import { Briefcase, CalendarClock, ExternalLink, Mail, Phone, Star } from "lucide-react";
import Link from "next/link";

interface CleanerDetail {
  cleaner: Cleaner;
  upcoming_jobs: Array<{ id: number; reference: string; scheduled_date: string; start_time: string; service: string; customer: string; status: string }>;
  recent_reviews: Array<{ id: number; rating: number; comment: string; created_at: string }>;
}

/**
 * Compact staff profile shown as a left-hand side panel, opposite the job
 * detail sheet — click a cleaner's name on a booking to open it. Reuses the
 * same `admin/cleaners/{id}` query as the full staff page.
 */
export function StaffDetailSheet({
  cleanerId,
  open,
  onOpenChange,
  onJobClick,
}: {
  cleanerId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onJobClick?: (bookingId: number) => void;
}) {
  const { data } = useQuery({
    queryKey: ["admin", "cleaner", String(cleanerId)],
    queryFn: () => apiGet<CleanerDetail>(`admin/cleaners/${cleanerId}`),
    enabled: open && !!cleanerId,
  });

  const c = data?.cleaner;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            {c?.name ?? "Staff member"}
            {c ? <VerificationBadge status={c.verification_status} /> : null}
          </SheetTitle>
          <SheetDescription>{c ? (c.is_available ? "Available for work" : "Unavailable") : ""}</SheetDescription>
        </SheetHeader>

        {!c ? (
          <div className="py-4"><LoadingCards count={2} /></div>
        ) : (
          <div className="space-y-5 py-4 text-sm">
            <div className="flex items-center gap-3">
              <PersonAvatar name={c.name} src={c.avatar_url} className="h-14 w-14 text-lg" />
              <div className="min-w-0 space-y-1">
                {c.phone ? (
                  <a href={`tel:${c.phone}`} className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
                    <Phone className="h-3.5 w-3.5 shrink-0" />{c.phone}
                  </a>
                ) : null}
                {c.email ? (
                  <a href={`mailto:${c.email}`} className="flex items-center gap-2 break-all text-muted-foreground hover:text-foreground">
                    <Mail className="h-3.5 w-3.5 shrink-0" />{c.email}
                  </a>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Star className="h-3.5 w-3.5" /> Rating</p>
                <p className="font-semibold">★ {c.rating_avg} <span className="text-xs font-normal text-muted-foreground">({c.rating_count})</span></p>
              </div>
              <div className="rounded-xl border px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Briefcase className="h-3.5 w-3.5" /> Completed</p>
                <p className="font-semibold">{c.completed_jobs_count}</p>
              </div>
            </div>

            {c.bio ? <p className="text-muted-foreground">{c.bio}</p> : null}

            {(c.skills as Service[])?.length ? (
              <div>
                <p className="mb-1.5 font-medium">Skills</p>
                <div className="flex flex-wrap gap-1.5">
                  {(c.skills as Service[]).map((s) => <Badge key={s.id} variant="secondary">{s.name}</Badge>)}
                </div>
              </div>
            ) : null}

            {(c.working_hours as WorkingHour[])?.length ? (
              <div>
                <p className="mb-1.5 font-medium">Working hours</p>
                <div className="space-y-1">
                  {(c.working_hours as WorkingHour[]).slice().sort((a, b) => a.day_of_week - b.day_of_week).map((h) => (
                    <div key={h.day_of_week} className="flex justify-between text-muted-foreground">
                      <span>{DAY_LABELS[h.day_of_week]}</span>
                      <span className="tabular-nums">{h.is_off ? "Off" : `${formatTime24(h.start_time)}–${formatTime24(h.end_time)}`}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div>
              <p className="mb-1.5 flex items-center gap-1.5 font-medium"><CalendarClock className="h-4 w-4" /> Upcoming jobs</p>
              {!data || data.upcoming_jobs.length === 0 ? (
                <p className="text-muted-foreground">No upcoming jobs.</p>
              ) : (
                <div className="space-y-1.5">
                  {data.upcoming_jobs.map((j) => {
                    const inner = (
                      <>
                        <span className="min-w-0 truncate">{j.reference} · {j.service}</span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">{formatDate(j.scheduled_date, "d MMM")} {formatTime24(j.start_time)}</span>
                      </>
                    );
                    return onJobClick ? (
                      <button
                        key={j.id}
                        type="button"
                        onClick={() => onJobClick(j.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors hover:bg-muted/40"
                      >
                        {inner}
                      </button>
                    ) : (
                      <div key={j.id} className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2">
                        {inner}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <Button asChild variant="outline" className="w-full">
              <Link href={`/admin/staff/${c.id}`}><ExternalLink className="h-4 w-4" /> Open full profile</Link>
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
