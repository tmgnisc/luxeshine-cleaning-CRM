"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiSend, ApiError } from "@/lib/api";
import type { Opportunity, OpportunitySource, OpportunityStage } from "@/lib/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const STAGES: { value: OpportunityStage; label: string }[] = [
  { value: "new_enquiry", label: "New enquiry" },
  { value: "contacted", label: "Contacted" },
  { value: "quote_sent", label: "Quote sent" },
  { value: "follow_up", label: "Follow up" },
  { value: "won", label: "Won" },
  { value: "job_done", label: "Job done" },
  { value: "lost", label: "Lost" },
];

const SOURCES: { value: OpportunitySource; label: string }[] = [
  { value: "google_ads", label: "Google Ads" },
  { value: "meta", label: "Meta" },
  { value: "tiktok", label: "TikTok" },
  { value: "direct", label: "Direct or untagged" },
  { value: "referral", label: "Referral" },
  { value: "other", label: "Other" },
];

export function OpportunityFormDialog({
  open,
  onOpenChange,
  editOpportunity,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editOpportunity?: Opportunity | null;
}) {
  const qc = useQueryClient();
  const isEdit = Boolean(editOpportunity);

  const [form, setForm] = useState({
    contact_name: "",
    contact_email: "",
    contact_phone: "",
    title: "",
    value: "",
    stage: "new_enquiry" as OpportunityStage,
    source: "direct" as OpportunitySource,
    notes: "",
  });

  useEffect(() => {
    if (open) {
      setForm({
        contact_name: editOpportunity?.contact_name ?? "",
        contact_email: editOpportunity?.contact_email ?? "",
        contact_phone: editOpportunity?.contact_phone ?? "",
        title: editOpportunity?.title ?? "",
        value: editOpportunity ? String(editOpportunity.value) : "",
        stage: editOpportunity?.stage ?? "new_enquiry",
        source: editOpportunity?.source ?? "direct",
        notes: editOpportunity?.notes ?? "",
      });
    }
  }, [open, editOpportunity]);

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        contact_name: form.contact_name,
        contact_email: form.contact_email || null,
        contact_phone: form.contact_phone || null,
        title: form.title || null,
        value: form.value === "" ? 0 : Number(form.value),
        stage: form.stage,
        source: form.source,
        notes: form.notes || null,
      };
      return isEdit
        ? apiSend("patch", `admin/opportunities/${editOpportunity!.id}`, payload)
        : apiSend("post", "admin/opportunities", payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "opportunities"] });
      qc.invalidateQueries({ queryKey: ["admin", "pipeline"] });
      qc.invalidateQueries({ queryKey: ["admin", "attribution"] });
      qc.invalidateQueries({ queryKey: ["admin", "lead-metrics"] });
      toast.success(isEdit ? "Opportunity updated." : "Opportunity created.");
      onOpenChange(false);
    },
    onError: (e: unknown) => toast.error(e instanceof ApiError ? e.message : "Could not save."),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit opportunity" : "New opportunity"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="opp-name">Contact name</Label>
            <Input id="opp-name" value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} placeholder="Jane Doe" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="opp-email">Email</Label>
              <Input id="opp-email" type="email" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="opp-phone">Phone</Label>
              <Input id="opp-phone" value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="opp-title">Service interest</Label>
            <Input id="opp-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Deep clean, 3-bed house…" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="opp-value">Value</Label>
              <Input id="opp-value" type="number" min="0" step="0.01" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="0.00" />
            </div>
            <div className="space-y-1.5">
              <Label>Stage</Label>
              <Select value={form.stage} onValueChange={(v) => setForm({ ...form, stage: v as OpportunityStage })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STAGES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Source</Label>
            <Select value={form.source} onValueChange={(v) => setForm({ ...form, source: v as OpportunitySource })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {SOURCES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="opp-notes">Notes</Label>
            <Textarea id="opp-notes" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={!form.contact_name.trim() || save.isPending}>
            {isEdit ? "Save changes" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
