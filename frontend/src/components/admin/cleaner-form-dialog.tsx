"use client";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import type { Cleaner, Service } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const EMPTY = { name: "", email: "", phone: "", bio: "", send_invite: true };

export function CleanerFormDialog({ open, onOpenChange, cleaner }: { open: boolean; onOpenChange: (o: boolean) => void; cleaner?: Cleaner | null }) {
  const qc = useQueryClient();
  const isEdit = Boolean(cleaner);
  const [form, setForm] = useState(EMPTY);
  const [skills, setSkills] = useState<number[]>([]);

  const services = useQuery({ queryKey: ["admin", "services", "all"], queryFn: () => apiGet<Service[]>("admin/services", { params: { per_page: 100 } }), enabled: open });

  // Load the edited cleaner's values when the dialog opens.
  useEffect(() => {
    if (!open) return;
    if (cleaner) {
      setForm({ name: cleaner.name, email: cleaner.email, phone: cleaner.phone ?? "", bio: cleaner.bio ?? "", send_invite: false });
      setSkills((cleaner.skills ?? []).map((s) => s.id));
    } else {
      setForm(EMPTY);
      setSkills([]);
    }
  }, [open, cleaner]);

  const save = useMutation({
    mutationFn: () => {
      const payload = { name: form.name, email: form.email, phone: form.phone, bio: form.bio, skills };
      return isEdit
        ? apiSend("put", `admin/cleaners/${cleaner!.id}`, payload)
        : apiSend("post", "admin/cleaners", { ...payload, send_invite: form.send_invite });
    },
    onSuccess: () => {
      toast.success(isEdit ? "Cleaner updated." : "Cleaner created.");
      qc.invalidateQueries({ queryKey: ["admin", "cleaners"] });
      if (isEdit) qc.invalidateQueries({ queryKey: ["admin", "cleaner", cleaner!.id] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not save cleaner."),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{isEdit ? "Edit cleaner" : "Add cleaner"}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label>Full name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Email</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          </div>
          <div className="space-y-1.5"><Label>Bio</Label><Textarea value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} rows={2} /></div>
          <div className="space-y-2">
            <Label>Skills (services)</Label>
            <div className="grid grid-cols-2 gap-2">
              {services.data?.map((s) => (
                <label key={s.id} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                  <Checkbox
                    checked={skills.includes(s.id)}
                    onCheckedChange={(c) => setSkills((prev) => (c ? [...prev, s.id] : prev.filter((x) => x !== s.id)))}
                  />
                  {s.name}
                </label>
              ))}
            </div>
          </div>
          {!isEdit ? (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={form.send_invite} onCheckedChange={(c) => setForm({ ...form, send_invite: Boolean(c) })} />
              Send invite email to set password
            </label>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || !form.name || !form.email}>{isEdit ? "Save changes" : "Create cleaner"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
