"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { TimeOff } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { toast } from "sonner";

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  approved: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  rejected: "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300",
  cancelled: "bg-muted text-muted-foreground",
};

/**
 * Admin panel to review cleaner time-off requests: approve, decline, or cancel
 * an already-approved block. Only approved time off blocks the schedule.
 */
export function TimeOffRequestsCard() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["admin", "time-off"],
    queryFn: () => apiGet<TimeOff[]>("admin/time-off", { params: { per_page: 50 } }),
  });

  const act = useMutation({
    mutationFn: ({ id, action }: { id: number; action: "approve" | "reject" | "cancel" }) => apiSend("patch", `admin/time-off/${id}/${action}`),
    onSuccess: (_r, { action }) => {
      toast.success(action === "approve" ? "Time off approved." : action === "reject" ? "Request declined." : "Time off cancelled.");
      qc.invalidateQueries({ queryKey: ["admin", "time-off"] });
      qc.invalidateQueries({ queryKey: ["admin", "cleaners"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not update the request."),
  });

  const rows = data ?? [];
  const pending = rows.filter((r) => r.status === "pending");

  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="text-base">
          Time-off requests
          {pending.length ? <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{pending.length} pending</span> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No time-off requests.</p>
        ) : rows.map((t) => (
          <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm">
            <div className="min-w-0">
              <span className="font-medium">{t.cleaner?.name ?? "Cleaner"}</span>
              <span className="text-muted-foreground"> · {formatDate(t.start_date)} – {formatDate(t.end_date)}{t.reason ? ` · ${t.reason}` : ""}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[t.status ?? "approved"] ?? ""}`}>{t.status ?? "approved"}</span>
              {t.status === "pending" ? (
                <>
                  <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ id: t.id, action: "approve" })}><Check className="h-3.5 w-3.5" /> Approve</Button>
                  <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: t.id, action: "reject" })}><X className="h-3.5 w-3.5" /> Decline</Button>
                </>
              ) : t.status === "approved" ? (
                <Button size="sm" variant="outline" className="text-destructive" disabled={act.isPending} onClick={() => act.mutate({ id: t.id, action: "cancel" })}>Cancel time off</Button>
              ) : null}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
