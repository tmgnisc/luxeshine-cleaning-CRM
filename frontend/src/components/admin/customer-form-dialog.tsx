"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CitySelect } from "@/components/shared/city-select";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Address, Customer, CustomerEntityType } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, Plus, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

const NZBN_URL = "https://www.nzbn.govt.nz/";
const SHIPPING_LABEL = "Shipping";

type AddressFields = {
  id?: number;
  label: string;
  line1: string;
  line2: string;
  suburb: string;
  city: string;
  postal_code: string;
  access_instructions: string;
};

type FormState = {
  entity_type: CustomerEntityType;
  name: string;
  contact_person: string;
  email: string;
  phone: string;
  additional_emails: string[];
  additional_phones: string[];
  nzbn: string;
  contact_id: string;
  customer_since: string;
  notes: string;
  is_active: boolean;
  send_invite: boolean;
  billing: AddressFields;
  shipping_same: boolean;
  shipping: AddressFields;
};

const emptyAddress = (label: string): AddressFields => ({ label, line1: "", line2: "", suburb: "", city: "", postal_code: "", access_instructions: "" });

const EMPTY: FormState = {
  entity_type: "company",
  name: "", contact_person: "", email: "", phone: "", additional_emails: [], additional_phones: [], nzbn: "", contact_id: "",
  customer_since: "", notes: "", is_active: true, send_invite: false,
  billing: emptyAddress("Billing"),
  shipping_same: true,
  shipping: emptyAddress(SHIPPING_LABEL),
};

function toFields(a: Address | undefined, fallbackLabel: string): AddressFields {
  if (!a) return emptyAddress(fallbackLabel);
  return {
    id: a.id,
    label: a.label ?? fallbackLabel,
    line1: a.line1 ?? "",
    line2: a.line2 ?? "",
    suburb: a.suburb ?? "",
    city: a.city ?? "",
    postal_code: a.postal_code ?? "",
    access_instructions: a.access_instructions ?? "",
  };
}

function toPayload(a: AddressFields, isDefault: boolean) {
  return {
    ...(a.id ? { id: a.id } : {}),
    label: a.label || (isDefault ? "Billing" : SHIPPING_LABEL),
    line1: a.line1,
    line2: a.line2 || null,
    suburb: a.suburb || null,
    city: a.city,
    postal_code: a.postal_code || null,
    access_instructions: a.access_instructions || null,
    is_default: isDefault,
  };
}

const filled = (a: AddressFields) => a.line1.trim() !== "";
const incomplete = (a: AddressFields) => filled(a) && a.city.trim() === "";

/** Collapsible section, styled like an accounting-app "create contact" panel. */
function Section({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between py-3 text-left text-sm font-semibold"
        aria-expanded={open}
      >
        {title}
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open ? <div className="space-y-3 pb-4">{children}</div> : null}
    </div>
  );
}

function AddressInputs({ value, onChange, showAccess }: { value: AddressFields; onChange: (a: AddressFields) => void; showAccess?: boolean }) {
  const set = (k: keyof AddressFields, v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="space-y-1.5 sm:col-span-2"><Label>Address line 1</Label><Input value={value.line1} onChange={(e) => set("line1", e.target.value)} placeholder="Street address" /></div>
      <div className="space-y-1.5 sm:col-span-2"><Label>Address line 2</Label><Input value={value.line2} onChange={(e) => set("line2", e.target.value)} placeholder="Apartment, unit (optional)" /></div>
      <div className="space-y-1.5"><Label>Suburb</Label><Input value={value.suburb} onChange={(e) => set("suburb", e.target.value)} placeholder="Optional" /></div>
      <div className="space-y-1.5"><Label>City / town</Label><CitySelect value={value.city} onChange={(v) => set("city", v)} /></div>
      <div className="space-y-1.5"><Label>Postal code</Label><Input value={value.postal_code} onChange={(e) => set("postal_code", e.target.value)} placeholder="Optional" /></div>
      {showAccess ? (
        <div className="space-y-1.5 sm:col-span-2"><Label>Access instructions</Label><Textarea rows={2} value={value.access_instructions} onChange={(e) => set("access_instructions", e.target.value)} placeholder="Gate code, parking, pets… (optional)" /></div>
      ) : null}
      {incomplete(value) ? <p className="text-xs text-destructive sm:col-span-2">Area and city are required when an address line is entered.</p> : null}
    </div>
  );
}

export function CustomerFormDialog({
  open, onOpenChange, customer, initialName, onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer: Customer | null;
  /** Prefill the name when creating from a type-ahead search. */
  initialName?: string;
  /** Called with the saved customer (e.g. to select it in a picker). */
  onSaved?: (customer: Customer) => void;
}) {
  const qc = useQueryClient();
  const isEdit = customer !== null;
  const [form, setForm] = useState<FormState>(EMPTY);
  // Bumped whenever the form is (re)hydrated so collapsible sections re-evaluate their default open state.
  const [formKey, setFormKey] = useState(0);

  // Load full detail (with addresses) when editing.
  const detail = useQuery({
    queryKey: ["admin", "customer", customer?.id],
    queryFn: () => apiGet<Customer>(`admin/customers/${customer!.id}`),
    enabled: open && isEdit,
  });

  useEffect(() => {
    if (!open) return;
    if (!isEdit) {
      setForm({ ...EMPTY, name: initialName ?? "" });
      setFormKey((k) => k + 1);
      return;
    }
    const c = detail.data;
    if (!c) return;
    const addresses = c.addresses ?? [];
    const billing = addresses.find((a) => a.is_default) ?? addresses[0];
    const shipping = addresses.find((a) => !a.is_default && a.label === SHIPPING_LABEL);
    setForm({
      entity_type: c.entity_type ?? "individual",
      name: c.name ?? "",
      contact_person: c.contact_person ?? "",
      email: c.email ?? "",
      phone: c.phone ?? "",
      additional_emails: c.additional_emails ?? [],
      additional_phones: c.additional_phones ?? [],
      nzbn: c.nzbn ?? "",
      contact_id: c.contact_id ?? "",
      customer_since: c.customer_since ?? "",
      notes: c.notes ?? "",
      is_active: c.is_active ?? true,
      send_invite: false,
      billing: toFields(billing, "Billing"),
      shipping_same: !shipping,
      shipping: toFields(shipping, SHIPPING_LABEL),
    });
    setFormKey((k) => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isEdit, detail.data]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const isCompany = form.entity_type === "company";
  const nzbnDigits = form.nzbn.replace(/\s+/g, "");
  const nzbnInvalid = nzbnDigits !== "" && !/^\d{13}$/.test(nzbnDigits);
  const badExtraEmail = form.additional_emails.some((v) => v.trim() !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()));
  const addressInvalid = incomplete(form.billing) || (!form.shipping_same && incomplete(form.shipping));

  const save = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {
        entity_type: form.entity_type,
        name: form.name,
        contact_person: isCompany ? form.contact_person || null : null,
        email: form.email,
        phone: form.phone || null,
        additional_emails: form.additional_emails.map((v) => v.trim()).filter(Boolean),
        additional_phones: form.additional_phones.map((v) => v.trim()).filter(Boolean),
        nzbn: nzbnDigits || null,
        contact_id: form.contact_id || null,
        customer_since: form.customer_since || null,
        notes: form.notes || null,
      };
      if (isEdit) payload.is_active = form.is_active;
      if (!isEdit) payload.send_invite = form.send_invite;

      const addresses = [];
      if (filled(form.billing)) addresses.push(toPayload(form.billing, true));
      if (!form.shipping_same && filled(form.shipping)) addresses.push(toPayload({ ...form.shipping, label: SHIPPING_LABEL }, false));
      if (addresses.length) payload.addresses = addresses;

      return isEdit
        ? apiSend<Customer>("put", `admin/customers/${customer!.id}`, payload)
        : apiSend<Customer>("post", "admin/customers", payload);
    },
    onSuccess: (saved) => {
      toast.success(isEdit ? "Customer updated." : "Customer created.");
      onSaved?.(saved);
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
        <DialogHeader><DialogTitle className="text-center">{isEdit ? "Edit customer" : "Create customer"}</DialogTitle></DialogHeader>

        {loadingDetail ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-4">
            {/* Entity type */}
            <fieldset className="space-y-1.5">
              <legend className="mb-1.5 text-sm text-muted-foreground">Entity type</legend>
              {(["company", "individual"] as const).map((t) => (
                <label key={t} className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="entity_type"
                    value={t}
                    checked={form.entity_type === t}
                    onChange={() => set("entity_type", t)}
                    className="h-4 w-4 accent-primary"
                  />
                  {t === "company" ? "Company" : "Individual"}
                </label>
              ))}
            </fieldset>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>{isCompany ? "Company name" : "Full name"} <span className="text-destructive">*</span></Label>
                <Input value={form.name} onChange={(e) => set("name", e.target.value)} />
              </div>
              {isCompany ? (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Contact person</Label>
                  <Input value={form.contact_person} onChange={(e) => set("contact_person", e.target.value)} placeholder="Who we deal with (optional)" />
                </div>
              ) : null}
              <div className="space-y-1.5"><Label>Email <span className="text-destructive">*</span></Label><Input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Phone</Label><Input value={form.phone} onChange={(e) => set("phone", e.target.value)} /></div>
              <MultiValueInput
                label="Alternative email"
                type="email"
                addLabel="Add another email"
                placeholder="e.g. accounts@company.co.nz"
                values={form.additional_emails}
                onChange={(v) => set("additional_emails", v)}
                invalid={(v) => v.trim() !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())}
                invalidText="Enter a valid email address."
              />
              <MultiValueInput
                label="Alternative phone"
                type="tel"
                addLabel="Add another phone"
                placeholder="e.g. 021 123 4567"
                values={form.additional_phones}
                onChange={(v) => set("additional_phones", v)}
              />
            </div>

            <div key={formKey} className="border-t">
              <Section title="NZBN & Contact ID" defaultOpen={isEdit && (!!form.nzbn || !!form.contact_id)}>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label>NZBN</Label>
                    <a href={NZBN_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                      Check NZBN <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <Input inputMode="numeric" value={form.nzbn} onChange={(e) => set("nzbn", e.target.value)} placeholder="13-digit NZ Business Number" maxLength={17} />
                  {nzbnInvalid ? <p className="text-xs text-destructive">NZBN must be exactly 13 digits.</p> : null}
                </div>
                <div className="space-y-1.5">
                  <Label>Contact ID</Label>
                  <Input value={form.contact_id} onChange={(e) => set("contact_id", e.target.value)} placeholder="Your reference / account code (optional)" />
                </div>
                <div className="space-y-1.5">
                  <Label>Customer since</Label>
                  <Input type="date" value={form.customer_since} onChange={(e) => set("customer_since", e.target.value)} />
                </div>
              </Section>

              <Section title="Billing address" defaultOpen={isEdit && filled(form.billing)}>
                <AddressInputs value={form.billing} onChange={(a) => set("billing", a)} showAccess />
              </Section>

              <Section title="Shipping address" defaultOpen={isEdit && !form.shipping_same}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="accent-primary" checked={form.shipping_same} onChange={(e) => set("shipping_same", e.target.checked)} />
                  Same as billing address
                </label>
                {!form.shipping_same ? <AddressInputs value={form.shipping} onChange={(a) => set("shipping", a)} /> : null}
              </Section>

              <Section title="Notes" defaultOpen={isEdit && !!form.notes}>
                <Textarea rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Internal notes about this customer (optional)" />
              </Section>
            </div>

            {isEdit ? (
              <label className="flex items-center justify-between rounded-xl border px-4 py-3">
                <span className="text-sm font-medium">Account active</span>
                <Switch checked={form.is_active} onCheckedChange={(v) => set("is_active", v)} />
              </label>
            ) : (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="accent-primary" checked={form.send_invite} onChange={(e) => set("send_invite", e.target.checked)} />
                Send account invite email
              </label>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            onClick={() => save.mutate()}
            disabled={save.isPending || loadingDetail || !form.name.trim() || !form.email.trim() || addressInvalid || nzbnInvalid || badExtraEmail}
          >
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A list of optional extra values (emails / phones) with add & remove controls. */
function MultiValueInput({
  label, values, onChange, addLabel, placeholder, type = "text", invalid, invalidText,
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  addLabel: string;
  placeholder?: string;
  type?: string;
  invalid?: (value: string) => boolean;
  invalidText?: string;
}) {
  const update = (i: number, v: string) => onChange(values.map((x, j) => (j === i ? v : x)));
  return (
    <div className="space-y-1.5 sm:col-span-2">
      {values.length ? <Label>{label}{values.length > 1 ? "s" : ""}</Label> : null}
      {values.map((v, i) => (
        <div key={i} className="space-y-1">
          <div className="flex gap-2">
            <Input type={type} value={v} placeholder={placeholder} onChange={(e) => update(i, e.target.value)} autoFocus={v === "" && i === values.length - 1} />
            <Button type="button" variant="ghost" size="icon" title="Remove" onClick={() => onChange(values.filter((_, j) => j !== i))}>
              <X className="h-4 w-4" />
            </Button>
          </div>
          {invalid?.(v) ? <p className="text-xs text-destructive">{invalidText}</p> : null}
        </div>
      ))}
      <button type="button" onClick={() => onChange([...values, ""])} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
        <Plus className="h-3.5 w-3.5" /> {addLabel}
      </button>
    </div>
  );
}
