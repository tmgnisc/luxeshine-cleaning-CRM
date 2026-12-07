"use client";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, formatTime } from "@/lib/format";
import type { Booking } from "@/lib/types";
import { CalendarClock, Check, X } from "lucide-react";
import { useState } from "react";

/**
 * The amber "reschedule requested" panel: shows the slot the customer wants and
 * lets an admin approve or decline it with an optional note. Used in the booking
 * detail sheet and in the Reschedule requests tab.
 */
export function RescheduleResolveBox({
  booking,
  pending,
  onResolve,
}: {
  booking: Booking;
  pending: boolean;
  onResolve: (action: "approve" | "reject", note?: string) => void;
}) {
  const [note, setNote] = useState("");

  return (
    <div className="space-y-2 rounded-xl border border-amber-300/60 bg-amber-50 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-amber-900 dark:text-amber-200">
        <CalendarClock className="h-4 w-4" />Reschedule requested
      </p>
      <p className="text-sm text-amber-900/90 dark:text-amber-200/90">
        Customer wants {booking.reschedule_date ? formatDate(booking.reschedule_date) : ""}
        {booking.reschedule_start_time ? ` at ${formatTime(booking.reschedule_start_time)}` : ""}
        {booking.reschedule_reason ? ` — “${booking.reschedule_reason}”` : ""}.
      </p>
      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        placeholder="Add a note (optional) — recorded in the timeline; declines also email it to the customer."
        className="bg-white/70 text-sm dark:bg-background/40"
      />
      <div className="flex gap-2">
        <Button size="sm" disabled={pending} onClick={() => onResolve("approve", note.trim() || undefined)}>
          <Check className="h-3.5 w-3.5" /> Approve
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => onResolve("reject", note.trim() || undefined)}>
          <X className="h-3.5 w-3.5" /> Decline
        </Button>
      </div>
    </div>
  );
}
