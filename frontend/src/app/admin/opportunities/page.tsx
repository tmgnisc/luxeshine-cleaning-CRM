"use client";

import { OpportunityFormDialog } from "@/components/admin/opportunity-form-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { LoadingCards } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { useCurrency } from "@/hooks/use-settings";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Opportunity, OpportunitySource, OpportunityStage, PipelineColumn } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Sparkles } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

const STAGE_ACCENT: Record<OpportunityStage, string> = {
  new_enquiry: "from-slate-500 to-slate-600",
  contacted: "from-blue-500 to-blue-600",
  quote_sent: "from-indigo-500 to-indigo-600",
  follow_up: "from-amber-500 to-amber-600",
  won: "from-emerald-500 to-emerald-600",
  job_done: "from-teal-500 to-teal-600",
  lost: "from-rose-500 to-rose-600",
};

const SOURCE_BADGE: Record<OpportunitySource, string> = {
  google_ads: "bg-blue-100 text-blue-700",
  meta: "bg-indigo-100 text-indigo-700",
  tiktok: "bg-neutral-900 text-white",
  direct: "bg-neutral-100 text-neutral-600",
  referral: "bg-teal-100 text-teal-700",
  other: "bg-neutral-100 text-neutral-600",
};

export default function OpportunitiesPage() {
  const currency = useCurrency();
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Opportunity | null>(null);
  const [dragStage, setDragStage] = useState<OpportunityStage | null>(null);

  const { data: columns, isLoading } = useQuery({
    queryKey: ["admin", "opportunities", "board"],
    queryFn: () => apiGet<PipelineColumn[]>("admin/opportunities/board"),
  });

  const move = useMutation({
    mutationFn: ({ id, stage }: { id: number; stage: OpportunityStage }) =>
      apiSend("patch", `admin/opportunities/${id}/stage`, { stage }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "opportunities"] });
      qc.invalidateQueries({ queryKey: ["admin", "pipeline"] });
      qc.invalidateQueries({ queryKey: ["admin", "attribution"] });
      qc.invalidateQueries({ queryKey: ["admin", "lead-metrics"] });
    },
    onError: (e: unknown) => {
      toast.error(e instanceof ApiError ? e.message : "Could not move the card.");
      qc.invalidateQueries({ queryKey: ["admin", "opportunities", "board"] });
    },
  });

  const onDrop = (stage: OpportunityStage, e: React.DragEvent) => {
    e.preventDefault();
    setDragStage(null);
    const id = Number(e.dataTransfer.getData("text/opportunity-id"));
    const from = e.dataTransfer.getData("text/opportunity-stage");
    if (!id || from === stage) return;

    // Optimistically move the card between columns.
    qc.setQueryData<PipelineColumn[]>(["admin", "opportunities", "board"], (prev) => {
      if (!prev) return prev;
      let card: Opportunity | undefined;
      const stripped = prev.map((col) => {
        const found = col.opportunities.find((o) => o.id === id);
        if (found) card = found;
        return { ...col, opportunities: col.opportunities.filter((o) => o.id !== id) };
      });
      if (!card) return prev;
      const moved = { ...card, stage };
      return stripped.map((col) =>
        col.stage === stage ? { ...col, opportunities: [moved, ...col.opportunities] } : col,
      );
    });

    move.mutate({ id, stage });
  };

  const openNew = () => { setEditing(null); setDialogOpen(true); };
  const openEdit = (opp: Opportunity) => { setEditing(opp); setDialogOpen(true); };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Opportunities"
        subtitle="Your sales pipeline — drag a card between stages as a lead progresses."
        actions={<Button onClick={openNew}><Plus className="h-4 w-4" /> New opportunity</Button>}
      />

      {isLoading || !columns ? (
        <LoadingCards count={1} />
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {columns.map((col) => (
            <div
              key={col.stage}
              onDragOver={(e) => { e.preventDefault(); setDragStage(col.stage); }}
              onDragLeave={() => setDragStage((s) => (s === col.stage ? null : s))}
              onDrop={(e) => onDrop(col.stage, e)}
              className={cn(
                "flex w-72 shrink-0 flex-col rounded-2xl border bg-muted/30 transition-colors",
                dragStage === col.stage && "border-primary bg-primary/5",
              )}
            >
              <div className={cn("rounded-t-2xl bg-gradient-to-r px-4 py-3 text-white", STAGE_ACCENT[col.stage])}>
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{col.label}</span>
                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs">{col.count}</span>
                </div>
                <div className="mt-0.5 flex items-center justify-between text-xs text-white/85">
                  <span>{currency(col.value)}</span>
                  {col.reports_as ? (
                    <span className="inline-flex items-center gap-1" title="Reports back to the ad platform">
                      <Sparkles className="h-3 w-3" /> {col.reports_as}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex-1 space-y-2 p-2">
                {col.opportunities.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">Drop cards here</p>
                ) : (
                  col.opportunities.map((opp) => (
                    <button
                      key={opp.id}
                      type="button"
                      draggable
                      onClick={() => openEdit(opp)}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/opportunity-id", String(opp.id));
                        e.dataTransfer.setData("text/opportunity-stage", opp.stage);
                      }}
                      className="w-full cursor-grab rounded-xl border bg-background p-3 text-left shadow-sm transition-shadow hover:shadow active:cursor-grabbing"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium">{opp.contact_name}</span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums">{currency(opp.value)}</span>
                      </div>
                      {opp.title ? <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{opp.title}</p> : null}
                      <div className="mt-2 flex items-center justify-between">
                        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", SOURCE_BADGE[opp.source])}>
                          {opp.source_label}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">{opp.reference}</span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <OpportunityFormDialog open={dialogOpen} onOpenChange={setDialogOpen} editOpportunity={editing} />
    </div>
  );
}
