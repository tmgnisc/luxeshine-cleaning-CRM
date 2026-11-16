"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import type { Customer } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type FormState = {
  name: string;
  email: string;
  phone: string;
  customer_since: string;
  notes: string;
  is_active: boolean;
  send_invite: boolean;
  // Primary address
  address_id?: number;
  label: string;
  line1: string;
  line2: string;
  area: string;
  city: string;
  access_instructions: string;
};

const EMPTY: FormState = {
  name: "", email: "", phone: "", customer_since: "", notes: "", is_active: true, send_invite: false,
  label: "Home", line1: "", line2: "", area: "", city: "", access_instructions: "",
};

export function CustomerFormDialog({
  open, onOpenChange, customer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer: Customer | null;
}) {
  const qc = useQueryClient();
  const isEdit = customer !== null;
  const [form, setForm] = useState<FormState>(EMPTY);

  // Load full detail (with addresses) when editing.
  const detail = useQuery({
    queryKey: ["admin", "customer", customer?.id],
    queryFn: () => apiGet<Customer>(`admin/customers/${customer!.id}`),
    enabled: open && isEdit,
  });

  useEffect(() => {
    if (!open) return;
    if (!isEdit) {
      setForm(EMPTY);
      return;
    }
    const c = detail.data;
    if (!c) return;
    const addr = c.addresses?.find((a) => a.is_default) ?? c.addresses?.[0];
    setForm({
      name: c.name ?? "",
      email: c.email ?? "",
      phone: c.phone ?? "",
      customer_since: c.customer_since ?? "",
      notes: c.notes ?? "",
      is_active: c.is_active ?? true,
      send_invite: false,
      address_id: addr?.id,
      label: addr?.label ?? "Home",
      line1: addr?.line1 ?? "",
      line2: addr?.line2 ?? "",
      area: addr?.area ?? "",
      city: addr?.city ?? "",
      access_instructions: addr?.access_instructions ?? "",
    });
  }, [open, isEdit, detail.data]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const hasAddress = form.line1.trim() !== "";
  const addressIncomplete = hasAddress && (form.area.trim() === "" || form.city.trim() === "");

  const save = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {
        name: form.name,
        email: form.email,
        phone: form.phone || null,
        customer_since: form.customer_since || null,
        notes: form.notes || null,
      };
      if (isEdit) payload.is_active = form.is_active;
      if (!isEdit) payload.send_invite = form.send_invite;
      if (hasAddress) {
        payload.addresses = [{
          ...(form.address_id ? { id: form.address_id } : {}),
          label: form.label || "Home",
          line1: form.line1,
          line2: form.line2 || null,
          area: form.area,
          city: form.city,
          access_instructions: form.access_instructions || null,
          is_default: true,
        }];
      }
      return isEdit
        ? apiSend("put", `admin/customers/${customer!.id}`, payload)
        : apiSend("post", "admin/customers", payload);
    },
    onSuccess: () => {
      toast.success(isEdit ? "Customer updated." : "Customer created.");
      qc.invalidateQueries({ queryKey: ["admin", "customers"] });
      if (isEdit) qc.invalidateQueries({ queryKey: ["admin", "customer", customer!.id] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not save customer."),
  });

  const loadingDetail = isEdit && detail.isLoading;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{isEdit ? "Edit customer" : "Add customer"}</DialogTitle></DialogHeader>

        {loadingDetail ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2"><Label>Name</Label><Input value={form.name} onChange={(e) => set("name", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Email</Label><Input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Phone</Label><Input value={form.phone} onChange={(e) => set("phone", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Customer since</Label><Input type="date" value={form.customer_since} onChange={(e) => set("customer_since", e.target.value)} /></div>
            </div>

            <div className="space-y-1.5"><Label>Notes</Label><Textarea rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Internal notes about this customer (optional)" /></div>

            {/* Address */}
            <div className="space-y-3 rounded-xl border p-3">
              <p className="text-sm font-semibold">Address <span className="font-normal text-muted-foreground">(optional)</span></p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5"><Label>Label</Label><Input value={form.label} onChange={(e) => set("label", e.target.value)} placeholder="Home, Office…" /></div>
                <div className="space-y-1.5"><Label>Address line 1</Label><Input value={form.line1} onChange={(e) => set("line1", e.target.value)} placeholder="Street address" /></div>
                <div className="space-y-1.5"><Label>Address line 2</Label><Input value={form.line2} onChange={(e) => set("line2", e.target.value)} placeholder="Apartment, unit (optional)" /></div>
                <div className="space-y-1.5"><Label>Area / suburb</Label><Input value={form.area} onChange={(e) => set("area", e.target.value)} /></div>
                <div className="space-y-1.5"><Label>City / town</Label><Input value={form.city} onChange={(e) => set("city", e.target.value)} /></div>
                <div className="space-y-1.5 sm:col-span-2"><Label>Access instructions</Label><Textarea rows={2} value={form.access_instructions} onChange={(e) => set("access_instructions", e.target.value)} placeholder="Gate code, parking, pets… (optional)" /></div>
              </div>
              {addressIncomplete ? (
                <p className="text-xs text-destructive">Area and city are required when an address line is entered.</p>
              ) : null}
            </div>

            {isEdit ? (
              <label className="flex items-center justify-between rounded-xl border px-4 py-3">
                <span className="text-sm font-medium">Account active</span>
                <Switch checked={form.is_active} onCheckedChange={(v) => set("is_active", v)} />
              </label>
            ) : (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.send_invite} onChange={(e) => set("send_invite", e.target.checked)} />
                Send account invite email
              </label>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || loadingDetail || !form.name || !form.email || addressIncomplete}>
            {save.isPending ? "Saving…" : isEdit ? "Save changes" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
