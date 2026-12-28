"use client";

import { StatCard } from "@/components/shared/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-settings";
import { apiGet } from "@/lib/api";
import type { AttributionRow, LeadMetrics, PipelineRow } from "@/lib/types";
import { useQuery } from "@tanstack/react-query";
import { Clock, Hourglass, Trophy } from "lucide-react";
import Link from "next/link";

function formatWait(days: number): string {
  if (days <= 0) return "—";
  return days >= 1 ? `${Math.round(days)}d` : "<1d";
}

function formatResponse(minutes: number): string {
  if (minutes <= 0) return "—";
  if (minutes < 60) return `${minutes} min`;
  return `${(minutes / 60).toFixed(1)} h`;
}

export function PipelineDashboard() {
  const currency = useCurrency();

  const metrics = useQuery({ queryKey: ["admin", "lead-metrics"], queryFn: () => apiGet<LeadMetrics>("admin/dashboard/lead-metrics") });
  const pipeline = useQuery({ queryKey: ["admin", "pipeline"], queryFn: () => apiGet<PipelineRow[]>("admin/dashboard/pipeline") });
  const attribution = useQuery({ queryKey: ["admin", "attribution"], queryFn: () => apiGet<AttributionRow[]>("admin/dashboard/attribution") });

  const m = metrics.data;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Sales pipeline</h2>
        <Link href="/admin/opportunities" className="text-sm font-medium text-primary hover:underline">Open board →</Link>
      </div>

      {/* KPI tiles */}
      {m ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Awaiting first reply"
            value={m.awaiting_first_reply}
            hint={`of ${m.open_leads} open leads`}
            icon={Hourglass}
            accent="amber"
          />
          <StatCard label="Oldest wait" value={formatWait(m.oldest_wait_days)} hint="target under 1 hour" icon={Clock} accent="amber" />
          <StatCard label="Median response" value={formatResponse(m.median_response_minutes)} hint={`${m.responded_count} leads answered`} icon={Clock} accent="blue" />
          <StatCard
            label="Won opportunities"
            value={m.won_count}
            hint={`${m.won_rate}% of enquiries · ${currency(m.won_value)}`}
            icon={Trophy}
            accent="teal"
          />
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Pipeline by stage */}
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">Pipeline by stage</CardTitle></CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="pb-2 font-medium">Stage</th>
                  <th className="pb-2 text-right font-medium">Opps</th>
                  <th className="pb-2 text-right font-medium">Value</th>
                  <th className="pb-2 text-right font-medium">Reports back</th>
                </tr>
              </thead>
              <tbody>
                {pipeline.data?.map((row) => (
                  <tr key={row.stage} className="border-b border-border/50 last:border-0">
                    <td className="py-2 font-medium">{row.label}</td>
                    <td className="py-2 text-right tabular-nums">{row.count}</td>
                    <td className="py-2 text-right tabular-nums">{currency(row.value)}</td>
                    <td className="py-2 text-right">
                      {row.reports_as ? (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{row.reports_as}</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">nothing</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        {/* Attribution */}
        <Card className="rounded-2xl">
          <CardHeader><CardTitle className="text-base">Attribution of this month&apos;s leads</CardTitle></CardHeader>
          <CardContent>
            {attribution.data && attribution.data.length > 0 ? (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="pb-2 font-medium">Source</th>
                    <th className="pb-2 text-right font-medium">Leads</th>
                    <th className="pb-2 text-right font-medium">Won</th>
                    <th className="pb-2 text-right font-medium">Revenue</th>
                    <th className="pb-2 text-right font-medium">Click id</th>
                  </tr>
                </thead>
                <tbody>
                  {attribution.data.map((row) => (
                    <tr key={row.source} className="border-b border-border/50 last:border-0">
                      <td className="py-2 font-medium">{row.label}</td>
                      <td className="py-2 text-right tabular-nums">{row.leads}</td>
                      <td className="py-2 text-right tabular-nums">{row.won}</td>
                      <td className="py-2 text-right tabular-nums">{currency(row.revenue)}</td>
                      <td className="py-2 text-right"><span className="font-mono text-xs text-muted-foreground">{row.click_id}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">No leads yet this month.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
