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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCurrency } from "@/hooks/use-settings";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Address, Customer, Service } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

interface EligibleCleaner {
  id: number;
  name: string;
  rating_avg: number;
  eligible: boolean;
  reasons: string[];
}

export function BookingFormDialog({
  open,
  onOpenChange,
  initialDate,
  initialNotes,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialDate?: string;
  /** Prefilled customer notes, e.g. the property a turnover clean is for. */
  initialNotes?: string;
}) {
  const qc = useQueryClient();
  const currency = useCurrency();

  const [customerId, setCustomerId] = useState<string>("");
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [serviceIds, setServiceIds] = useState<number[]>([]);
  const [addressId, setAddressId] = useState<string>("");
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("10:00");
  const [duration, setDuration] = useState("2");
  const [durationTouched, setDurationTouched] = useState(false);
  const [cleanerIds, setCleanerIds] = useState<number[]>([]);
  const [notes, setNotes] = useState("");

  const services = useQuery({
    queryKey: ["admin", "services", "all"],
    queryFn: () => apiGet<Service[]>("admin/services", { params: { per_page: 100 } }),
    enabled: open,
  });
  const addresses = useQuery({
    queryKey: ["admin", "customer-addresses", customerId],
    queryFn: () => apiGet<Address[]>(`admin/customers/${customerId}/addresses`),
    enabled: open && !!customerId,
  });

  const selectedServices = useMemo(
    () => (services.data ?? []).filter((s) => serviceIds.includes(s.id)),
    [services.data, serviceIds],
  );

  const sumDefaultHours = useMemo(
    () => selectedServices.reduce((t, s) => t + s.default_duration_hours, 0),
    [selectedServices],
  );
  const sumLineTotals = useMemo(
    () => selectedServices.reduce((t, s) => t + s.price_per_hour * s.default_duration_hours, 0),
    [selectedServices],
  );
  const blendedRate = sumDefaultHours > 0 ? sumLineTotals / sumDefaultHours : 0;

  // Keep hours in sync with the selected services until the admin edits it.
  useEffect(() => {
    if (!durationTouched && sumDefaultHours > 0) setDuration(String(sumDefaultHours));
  }, [sumDefaultHours, durationTouched]);

  useEffect(() => {
    if (open) {
      setDate(initialDate ?? "");
      if (initialNotes) setNotes(initialNotes);
    }
  }, [open, initialDate, initialNotes]);

  const price = useMemo(() => {
    const d = Number(duration || 0);
    if (Math.abs(d - sumDefaultHours) < 0.001) return sumLineTotals;
    return blendedRate * d;
  }, [duration, sumDefaultHours, sumLineTotals, blendedRate]);

  const eligible = useQuery({
    queryKey: ["admin", "available-cleaners", serviceIds, date, startTime, duration],
    queryFn: () =>
      apiGet<EligibleCleaner[]>("admin/available-cleaners", {
        params: { service_ids: serviceIds, date, start_time: startTime, duration, show_all: true },
      }),
    enabled: open && serviceIds.length > 0 && !!date && !!startTime && !!duration,
  });

  // Drop any selected cleaner who becomes ineligible as the slot changes.
  useEffect(() => {
    if (!eligible.data) return;
    const ok = new Set(eligible.data.filter((c) => c.eligible).map((c) => c.id));
    setCleanerIds((ids) => ids.filter((id) => ok.has(id)));
  }, [eligible.data]);

  const create = useMutation({
    mutationFn: () =>
      apiSend("post", "admin/bookings", {
        customer_id: Number(customerId),
        service_ids: serviceIds,
        address_id: addressId ? Number(addressId) : null,
        cleaner_ids: cleanerIds,
        scheduled_date: date,
        start_time: startTime,
        duration_hours: Number(duration),
        customer_notes: notes || null,
      }),
    onSuccess: () => {
      toast.success("Booking created.");
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
      qc.invalidateQueries({ queryKey: ["admin", "calendars"] });
      onOpenChange(false);
      reset();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not create booking."),
  });

  const reset = () => {
    setCustomerId("");
    setCustomer(null);
    setServiceIds([]);
    setAddressId("");
    setDate("");
    setDuration("2");
    setDurationTouched(false);
    setCleanerIds([]);
    setNotes("");
  };

  const toggleService = (id: number) =>
    setServiceIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const toggleCleaner = (id: number) =>
    setCleanerIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const canSubmit = customerId && serviceIds.length > 0 && date && startTime && duration;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New booking</DialogTitle>
          <DialogDescription>Create a booking on behalf of a customer.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Field label="Customer">
            <CustomerPicker
              open={open}
              value={customer}
              onChange={(c) => { setCustomer(c); setCustomerId(c ? String(c.id) : ""); setAddressId(""); }}
            />
          </Field>

          <Field label={`Services${serviceIds.length ? ` (${serviceIds.length} selected)` : ""}`}>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border p-1">
              {services.data?.map((s) => {
                const checked = serviceIds.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className={cn("flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2.5 text-sm sm:py-2 transition-colors", checked ? "bg-primary/5" : "hover:bg-muted/50")}
                  >
                    <Checkbox checked={checked} onCheckedChange={() => toggleService(s.id)} />
                    <span className="flex-1">{s.name}</span>
                    <span className="text-xs text-muted-foreground">{currency(s.price_per_hour)}/h · {s.default_duration_hours}h</span>
                  </label>
                );
              })}
            </div>
          </Field>

          {customerId ? (
            <Field label="Address">
              <Select value={addressId} onValueChange={setAddressId}>
                <SelectTrigger><SelectValue placeholder="Select address" /></SelectTrigger>
                <SelectContent>
                  {addresses.data?.map((a) => (
                    <SelectItem key={a.id} value={String(a.id)}>{a.label} — {a.area}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Date" className="col-span-2 sm:col-span-1">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Start">
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </Field>
            <Field label="Hours">
              <Input type="number" step="0.5" min="0.5" value={duration} onChange={(e) => { setDuration(e.target.value); setDurationTouched(true); }} />
            </Field>
          </div>

          {selectedServices.length > 0 ? (
            <div className="rounded-xl bg-primary/5 px-3 py-2 text-sm">
              {selectedServices.length > 1 ? (
                <span className="text-muted-foreground">{selectedServices.length} services · {sumDefaultHours}h suggested · </span>
              ) : null}
              Estimated total: <span className="font-semibold">{currency(price)}</span>
            </div>
          ) : null}

          <Field label={`Cleaners${cleanerIds.length ? ` (${cleanerIds.length} assigned)` : ""}`}>
            {serviceIds.length === 0 || !date ? (
              <p className="rounded-xl border border-dashed px-3 py-2 text-sm text-muted-foreground">Pick service(s) and a date to see available cleaners.</p>
            ) : eligible.isLoading ? (
              <p className="px-1 text-sm text-muted-foreground">Checking availability…</p>
            ) : (
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border p-1">
                {eligible.data?.map((c) => {
                  const checked = cleanerIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-2.5 py-2.5 text-sm sm:py-2 transition-colors",
                        c.eligible ? "cursor-pointer hover:bg-muted/50" : "cursor-not-allowed opacity-60",
                        checked && "bg-primary/5",
                      )}
                    >
                      <Checkbox checked={checked} disabled={!c.eligible} onCheckedChange={() => c.eligible && toggleCleaner(c.id)} />
                      <span className="flex-1">{c.name}</span>
                      <span className="text-xs text-muted-foreground">{c.eligible ? `★ ${c.rating_avg}` : c.reasons[0] ?? "ineligible"}</span>
                    </label>
                  );
                })}
                {eligible.data?.length === 0 ? <p className="px-2 py-1 text-sm text-muted-foreground">No cleaners found.</p> : null}
              </div>
            )}
          </Field>

          <Field label="Customer notes">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Access, pets, parking…" />
          </Field>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!canSubmit || create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? "Creating…" : "Create booking"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}

/** Type-to-search customer picker (server-side search by name, email or phone). */
function CustomerPicker({
  open,
  value,
  onChange,
}: {
  open: boolean;
  value: Customer | null;
  onChange: (customer: Customer | null) => void;
}) {
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 250);
    return () => clearTimeout(t);
  }, [term]);

  useEffect(() => {
    if (!open) setTerm("");
  }, [open]);

  const results = useQuery({
    queryKey: ["admin", "customers", "picker", debounced],
    queryFn: () =>
      apiGet<Customer[]>("admin/customers", {
        params: { search: debounced || undefined, per_page: 25 },
      }),
    enabled: open && !value,
  });

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-xl border bg-primary/5 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{value.name}</p>
          <p className="truncate text-xs text-muted-foreground">{value.email}{value.phone ? ` · ${value.phone}` : ""}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Type a name, email or phone…"
          className="pl-9"
          autoComplete="off"
        />
      </div>
      <div className="max-h-56 overflow-y-auto rounded-xl border p-1">
        {results.isLoading ? (
          <p className="px-2 py-2 text-sm text-muted-foreground">Searching…</p>
        ) : (results.data ?? []).length === 0 ? (
          <p className="px-2 py-2 text-sm text-muted-foreground">
            {debounced ? `No customers match "${debounced}".` : "No customers yet."}
          </p>
        ) : (
          results.data?.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onChange(c)}
              className="flex w-full flex-col items-start rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-muted/60 sm:py-2"
            >
              <span className="text-sm font-medium">{c.name}</span>
              <span className="text-xs text-muted-foreground">{c.email}{c.phone ? ` · ${c.phone}` : ""}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
