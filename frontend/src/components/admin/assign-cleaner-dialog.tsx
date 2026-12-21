"use client";

import { PersonAvatar } from "@/components/shared/person-avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Booking } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

interface EligibleCleaner {
  id: number;
  name: string;
  avatar_url: string | null;
  rating_avg: number;
  eligible: boolean;
  reasons: string[];
}

export function AssignCleanerDialog({
  booking,
  open,
  onOpenChange,
}: {
  booking: Booking | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<number[]>([]);
  const [allowOverride, setAllowOverride] = useState(false);

  const serviceIds = booking?.services?.length ? booking.services.map((s) => s.id) : booking ? [booking.service_id] : [];

  // Initialise the selection from whoever is already assigned.
  useEffect(() => {
    if (!open || !booking) return;
    const current = booking.cleaners?.length
      ? booking.cleaners.map((c) => c.id)
      : booking.cleaner_id != null
        ? [booking.cleaner_id]
        : [];
    setSelected(current);
    setAllowOverride(false);
  }, [open, booking]);

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "assign-options", booking?.id],
    queryFn: () =>
      apiGet<EligibleCleaner[]>("admin/available-cleaners", {
        params: {
          service_ids: serviceIds,
          date: booking!.scheduled_date,
          start_time: booking!.start_time,
          duration: booking!.duration_hours,
          exclude_booking_id: booking!.id,
          show_all: true,
        },
      }),
    enabled: open && !!booking,
  });

  const toggle = (c: EligibleCleaner) => {
    // Picking a cleaner who fails the eligibility checks automatically turns on
    // the override, so an admin can always complete an assignment.
    if (!c.eligible) setAllowOverride(true);
    setSelected((ids) => (ids.includes(c.id) ? ids.filter((x) => x !== c.id) : [...ids, c.id]));
  };

  const assign = useMutation({
    mutationFn: () => apiSend("patch", `admin/bookings/${booking!.id}/assign`, { cleaner_ids: selected, allow_unavailable: allowOverride }),
    onSuccess: () => {
      toast.success("Assignment updated.");
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "booking", booking?.id] });
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not update assignment."),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign cleaners</DialogTitle>
          <DialogDescription>
            {booking ? `${booking.reference} · select one or more eligible cleaners.` : ""}
          </DialogDescription>
        </DialogHeader>

        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Checkbox checked={allowOverride} onCheckedChange={(c) => setAllowOverride(Boolean(c))} />
          Assign anyway — ignore working hours / skills / availability checks
        </label>

        <div className="max-h-80 space-y-1 overflow-y-auto rounded-xl border p-1">
          {isLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Checking availability…</p>
          ) : data?.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No cleaners found.</p>
          ) : (
            data?.map((c) => {
              const checked = selected.includes(c.id);
              return (
                <label
                  key={c.id}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors cursor-pointer hover:bg-muted/50",
                    checked && "bg-primary/5",
                  )}
                  title={c.reasons.join(" ")}
                >
                  <Checkbox checked={checked} onCheckedChange={() => toggle(c)} />
                  <PersonAvatar name={c.name} src={c.avatar_url} className="h-7 w-7 text-[10px]" />
                  <span className="flex-1 font-medium">{c.name}</span>
                  <span className={cn("text-xs", c.eligible ? "text-muted-foreground" : "text-amber-600")}>{c.eligible ? `★ ${c.rating_avg}` : c.reasons[0] ?? "ineligible"}</span>
                </label>
              );
            })
          )}
        </div>

        <DialogFooter className="flex items-center justify-between gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground">{selected.length} selected</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={() => assign.mutate()} disabled={assign.isPending}>
              {assign.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
