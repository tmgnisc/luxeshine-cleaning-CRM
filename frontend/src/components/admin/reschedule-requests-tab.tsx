"use client";

import { RescheduleResolveBox } from "@/components/admin/reschedule-resolve";
import { EmptyState, LoadingRows, ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { formatDate, formatTime } from "@/lib/format";
import type { Booking } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Eye } from "lucide-react";
import { toast } from "sonner";

/**
 * All bookings with a pending customer reschedule request, each resolvable
 * (approve / decline with a note) inline. Lives as a tab on the Bookings page.
 */
export function RescheduleRequestsTab({ onOpenBooking }: { onOpenBooking: (id: number) => void }) {
  const qc = useQueryClient();

  const list = useQuery({
    queryKey: ["admin", "reschedule-requests"],
    queryFn: () => apiGet<Booking[]>("admin/bookings", { params: { reschedule_status: "pending", per_page: 50 } }),
  });

  const resolve = useMutation({
    mutationFn: ({ id, action, note }: { id: number; action: "approve" | "reject"; note?: string }) =>
      apiSend("patch", `admin/bookings/${id}/reschedule/${action}`, action === "approve" ? { note: note || undefined } : { reason: note || undefined }),
    onSuccess: (_r, { action }) => {
      toast.success(action === "approve" ? "Reschedule approved." : "Reschedule declined.");
      qc.invalidateQueries({ queryKey: ["admin", "reschedule-requests"] });
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not update the request."),
  });

  if (list.isLoading) {
    return <LoadingRows />;
  }
  if (list.isError) {
    return <ErrorState onRetry={() => list.refetch()} />;
  }

  const rows = list.data ?? [];
  if (rows.length === 0) {
    return <EmptyState title="No pending reschedule requests" description="When a customer asks to move a booking, it appears here for you to approve or decline." icon={CalendarClock} />;
  }

  return (
    <div className="space-y-3">
      {rows.map((b) => (
        <div key={b.id} className="rounded-2xl border bg-card p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium">
                {b.reference} · {b.customer?.name ?? "Customer"}
              </p>
              <p className="text-sm text-muted-foreground">
                Currently {formatDate(b.scheduled_date)} at {formatTime(b.start_time)}
                {b.customer?.phone ? ` · ${b.customer.phone}` : ""}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => onOpenBooking(b.id)}>
              <Eye className="h-3.5 w-3.5" /> Open
            </Button>
          </div>
          <RescheduleResolveBox
            booking={b}
            pending={resolve.isPending}
            onResolve={(action, note) => resolve.mutate({ id: b.id, action, note })}
          />
        </div>
      ))}
    </div>
  );
}
