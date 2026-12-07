"use client";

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
import { Input } from "@/components/ui/input";
import { apiSend, ApiError } from "@/lib/api";
import type { Booking } from "@/lib/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { useEffect, useState } from "react";
import { toast } from "sonner";

/**
 * Clone an existing booking onto a new date — same customer, services and
 * pricing — so a repeat job can be rebooked in one step. The copy is created
 * as a pending, unpaid booking; the cleaner assignment is copied by default.
 */
export function BookingDuplicateDialog({
  booking,
  open,
  onOpenChange,
}: {
  booking: Booking | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [copyCleaners, setCopyCleaners] = useState(true);

  // Default the copy to one week after the source, at the same start time.
  useEffect(() => {
    if (!open || !booking) return;
    setDate(format(addDays(new Date(booking.scheduled_date), 7), "yyyy-MM-dd"));
    setStartTime((booking.start_time ?? "09:00").slice(0, 5));
    setCopyCleaners(true);
  }, [open, booking]);

  const duplicate = useMutation({
    mutationFn: () =>
      apiSend<Booking>("post", `admin/bookings/${booking!.id}/duplicate`, {
        scheduled_date: date,
        start_time: startTime,
        copy_cleaners: copyCleaners,
      }),
    onSuccess: (copy) => {
      toast.success(`Duplicated to ${copy.reference}.`);
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
      qc.invalidateQueries({ queryKey: ["admin", "status-counts"] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not duplicate this booking."),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Duplicate booking</DialogTitle>
          <DialogDescription>
            {booking
              ? `Copy ${booking.reference} — ${booking.customer?.name ?? "customer"} · ${booking.service?.name ?? "service"} — onto a new date.`
              : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5 text-sm">
            <span className="font-medium">New date</span>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="font-medium">Start time</span>
            <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </label>
        </div>

        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={copyCleaners} onCheckedChange={(c) => setCopyCleaners(Boolean(c))} />
          Copy the assigned cleaner(s) to the new booking
        </label>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => duplicate.mutate()} disabled={duplicate.isPending || !date}>
            {duplicate.isPending ? "Duplicating…" : "Duplicate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
