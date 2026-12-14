"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CitySelect } from "@/components/shared/city-select";
import { usePublicSettings } from "@/hooks/use-settings";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { formatCurrency, formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Address, AvailabilitySlot, Booking, Service } from "@/lib/types";
import { useAuth } from "@/providers/auth-provider";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

const STEPS = ["Services", "Date & time", "Address", "Notes", "Confirm"];
const STORE_KEY = "dtd_booking_wizard";

function Wizard() {
  const params = useSearchParams();
  const { user } = useAuth();
  const { data: settings } = usePublicSettings();
  const qc = useQueryClient();
  const currency = settings?.currency ?? "NZD";

  const [step, setStep] = useState(0);
  const [serviceIds, setServiceIds] = useState<number[]>([]);
  const [duration, setDuration] = useState(2);
  const [durationTouched, setDurationTouched] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [addressId, setAddressId] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState<Booking | null>(null);
  const [bookedAsGuest, setBookedAsGuest] = useState(false);

  // Guest (no account) checkout details.
  const [guest, setGuest] = useState({ name: "", email: "", phone: "" });
  const [guestAddr, setGuestAddr] = useState({ label: "Home", line1: "", line2: "", suburb: "", city: "Auckland", postal_code: "", access_instructions: "" });
  const isCustomer = !!user && user.role === "customer";

  const services = useQuery({ queryKey: ["public", "services"], queryFn: () => apiGet<Service[]>("public/services") });
  const selectedServices = useMemo(
    () => (services.data ?? []).filter((s) => serviceIds.includes(s.id)),
    [services.data, serviceIds],
  );
  const sumDefaultHours = useMemo(() => selectedServices.reduce((t, s) => t + s.default_duration_hours, 0), [selectedServices]);
  const sumLineTotals = useMemo(() => selectedServices.reduce((t, s) => t + s.price_per_hour * s.default_duration_hours, 0), [selectedServices]);
  const blendedRate = sumDefaultHours > 0 ? sumLineTotals / sumDefaultHours : 0;

  // Restore persisted wizard state (e.g. after signing in).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (Array.isArray(s.serviceIds)) setServiceIds(s.serviceIds);
        if (s.duration) { setDuration(s.duration); setDurationTouched(true); }
        if (s.date) setDate(s.date);
        if (s.time) setTime(s.time);
        if (s.notes) setNotes(s.notes);
        if (typeof s.step === "number") setStep(s.step);
      }
    } catch {}
  }, []);

  // Preselect service from ?service=slug.
  useEffect(() => {
    const slug = params.get("service");
    if (slug && services.data && serviceIds.length === 0) {
      const match = services.data.find((s) => s.slug === slug);
      if (match) setServiceIds([match.id]);
    }
  }, [params, services.data, serviceIds.length]);

  // Keep duration in sync with the selected services until the customer edits it.
  useEffect(() => {
    if (!durationTouched && sumDefaultHours > 0) setDuration(sumDefaultHours);
  }, [sumDefaultHours, durationTouched]);

  useEffect(() => {
    sessionStorage.setItem(STORE_KEY, JSON.stringify({ serviceIds, duration, date, time, notes, step }));
  }, [serviceIds, duration, date, time, notes, step]);

  const availability = useQuery({
    queryKey: ["public", "availability", serviceIds, date, duration],
    queryFn: () => apiGet<{ slots: AvailabilitySlot[] }>("public/availability", { params: { service_ids: serviceIds, date, duration } }),
    enabled: serviceIds.length > 0 && !!date && step === 1,
  });

  const addresses = useQuery({
    queryKey: ["customer", "addresses"],
    queryFn: () => apiGet<Address[]>("customer/addresses"),
    enabled: !!user && user.role === "customer" && step === 2,
  });

  const create = useMutation({
    mutationFn: () =>
      isCustomer
        ? apiSend<Booking>("post", "customer/bookings", {
            service_ids: serviceIds, address_id: addressId, scheduled_date: date,
            start_time: time, duration_hours: duration, customer_notes: notes || null,
          })
        : apiSend<Booking>("post", "public/bookings", {
            name: guest.name, email: guest.email, phone: guest.phone || null,
            service_ids: serviceIds, scheduled_date: date, start_time: time,
            duration_hours: duration, customer_notes: notes || null,
            address: {
              label: guestAddr.label || "Home", line1: guestAddr.line1, line2: guestAddr.line2 || null,
              suburb: guestAddr.suburb || null, city: guestAddr.city, postal_code: guestAddr.postal_code || null, access_instructions: guestAddr.access_instructions || null,
            },
          }),
    onSuccess: (booking) => {
      setConfirmed(booking);
      setBookedAsGuest(!isCustomer);
      sessionStorage.removeItem(STORE_KEY);
      if (isCustomer) qc.invalidateQueries({ queryKey: ["customer", "bookings"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not place booking."),
  });

  const price = Math.abs(duration - sumDefaultHours) < 0.001 ? sumLineTotals : blendedRate * duration;
  const today = new Date().toISOString().slice(0, 10);
  const serviceNames = selectedServices.map((s) => s.name).join(", ");

  const toggleService = (id: number) =>
    setServiceIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  if (confirmed) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary"><Check className="h-8 w-8" /></div>
        <h1 className="text-2xl font-semibold">Booking confirmed!</h1>
        <p className="mt-2 text-muted-foreground">Your reference is <span className="font-semibold text-foreground">{confirmed.reference}</span>.</p>
        {bookedAsGuest ? (
          <p className="mt-2 text-muted-foreground">We&apos;ve emailed <span className="font-medium text-foreground">{guest.email}</span> a confirmation with a link to view or change your booking — no account needed.</p>
        ) : null}
        <Card className="mt-6 rounded-2xl text-left"><CardContent className="space-y-2 p-5 text-sm">
          <Row label="Services" value={serviceNames} />
          <Row label="When" value={`${formatDate(date)} at ${formatTime(time)}`} />
          <Row label="Total" value={formatCurrency(price, currency)} />
        </CardContent></Card>
        <div className="mt-6 flex justify-center gap-3">
          {bookedAsGuest ? (
            confirmed.guest_token ? <Button asChild><Link href={`/guest/bookings/${confirmed.guest_token}`}>Manage booking</Link></Button> : null
          ) : (
            <Button asChild><Link href="/account/bookings">View my bookings</Link></Button>
          )}
          <Button asChild variant="outline"><Link href="/">Back home</Link></Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Book a cleaning</h1>

      {/* Progress */}
      <div className="mt-6 flex items-center gap-2">
        {STEPS.map((label, i) => (
          <div key={label} className="flex flex-1 items-center gap-2">
            <div className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold", i <= step ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
              {i < step ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </div>
            {i < STEPS.length - 1 ? <div className={cn("h-0.5 flex-1 rounded", i < step ? "bg-primary" : "bg-muted")} /> : null}
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm font-medium text-muted-foreground">Step {step + 1} of {STEPS.length}: {STEPS[step]}</p>

      <Card className="mt-5 rounded-2xl">
        <CardContent className="p-6">
          {/* Step 1: services (multi-select) */}
          {step === 0 && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">Select one or more services for your visit.</p>
              {services.data?.map((s) => {
                const checked = serviceIds.includes(s.id);
                return (
                  <button key={s.id} onClick={() => toggleService(s.id)}
                    className={cn("flex w-full items-center justify-between gap-3 rounded-xl border p-4 text-left transition-colors", checked ? "border-primary bg-primary/5" : "hover:bg-muted/50")}>
                    <div className="flex items-center gap-3">
                      <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-md border", checked ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40")}>
                        {checked ? <Check className="h-3.5 w-3.5" /> : null}
                      </span>
                      <div><p className="font-medium">{s.name}</p><p className="text-sm text-muted-foreground">{s.short_description}</p></div>
                    </div>
                    <span className="shrink-0 font-semibold text-primary">{formatCurrency(s.price_per_hour, currency)}/h</span>
                  </button>
                );
              })}
              {selectedServices.length > 0 ? (
                <div className="rounded-xl bg-primary/5 p-3 text-sm text-muted-foreground">
                  {selectedServices.length} selected · estimated <span className="font-semibold text-foreground">{formatCurrency(sumLineTotals, currency)}</span>
                </div>
              ) : null}
            </div>
          )}

          {/* Step 2: date & time */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="space-y-1.5"><Label>Date</Label><Input type="date" min={today} value={date} onChange={(e) => { setDate(e.target.value); setTime(""); }} /></div>
              {date ? (
                <div>
                  <Label>Available times</Label>
                  {availability.isLoading ? (
                    <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Checking availability…</p>
                  ) : availability.data && availability.data.slots.length > 0 ? (
                    <div className="mt-2 grid grid-cols-4 gap-2">
                      {availability.data.slots.map((slot) => (
                        <button key={slot.start_time} onClick={() => setTime(slot.start_time)}
                          className={cn("rounded-lg border py-2 text-sm", time === slot.start_time ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                          {formatTime(slot.start_time)}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-muted-foreground">No availability on this day. Please pick another date.</p>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {/* Step 3: address */}
          {step === 2 && (
            isCustomer ? (
              <AddressStep addresses={addresses.data ?? []} value={addressId} onChange={setAddressId} onAdded={() => addresses.refetch()} />
            ) : (
              <GuestDetailsStep guest={guest} setGuest={setGuest} addr={guestAddr} setAddr={setGuestAddr} />
            )
          )}

          {/* Step 4: notes */}
          {step === 3 && (
            <div className="space-y-2">
              <Label>Anything we should know? (optional)</Label>
              <Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Access instructions, pets, parking…" />
            </div>
          )}

          {/* Step 5: confirm */}
          {step === 4 && (
            <div className="space-y-2 text-sm">
              <Row label="Services" value={serviceNames} />
              <Row label="Date & time" value={`${formatDate(date)} at ${formatTime(time)}`} />
              <Row label="Address" value={isCustomer ? (addresses.data?.find((a) => a.id === addressId)?.label ?? "Selected address") : [guestAddr.line1, guestAddr.suburb, guestAddr.city, guestAddr.postal_code].filter(Boolean).join(", ")} />
              {!isCustomer ? <Row label="Contact" value={`${guest.name} · ${guest.email}`} /> : null}
              <div className="mt-3 flex items-center justify-between rounded-xl bg-primary/5 p-4">
                <span className="font-medium">Total</span><span className="text-xl font-semibold text-primary">{formatCurrency(price, currency)}</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Nav */}
      <div className="mt-5 flex justify-between">
        <Button variant="outline" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>Back</Button>
        {step < 4 ? (
          <Button disabled={!canAdvance(step, { services: serviceIds.length, date, time, isCustomer, addressId, guest, guestAddr })} onClick={() => setStep((s) => s + 1)}>Continue</Button>
        ) : (
          <Button disabled={create.isPending || !canAdvance(2, { services: serviceIds.length, date, time, isCustomer, addressId, guest, guestAddr })} onClick={() => create.mutate()}>
            {create.isPending ? "Booking…" : "Confirm booking"}
          </Button>
        )}
      </div>
    </div>
  );
}

function canAdvance(
  step: number,
  s: {
    services: number; date: string; time: string; isCustomer: boolean; addressId: number | null;
    guest: { name: string; email: string; phone: string };
    guestAddr: { line1: string; city: string };
  },
): boolean {
  if (step === 0) return s.services > 0;
  if (step === 1) return !!s.date && !!s.time;
  if (step === 2) {
    if (s.isCustomer) return !!s.addressId;
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.guest.email);
    return s.guest.name.trim().length > 0 && emailOk && !!s.guestAddr.line1 && !!s.guestAddr.city;
  }
  return true;
}

function AddressStep({ addresses, value, onChange, onAdded }: { addresses: Address[]; value: number | null; onChange: (id: number) => void; onAdded: () => void }) {
  const [adding, setAdding] = useState(addresses.length === 0);
  const [form, setForm] = useState({ label: "Home", line1: "", suburb: "", city: "Auckland", postal_code: "" });
  const save = useMutation({
    mutationFn: () => apiSend<Address>("post", "customer/addresses", form),
    onSuccess: (addr) => { toast.success("Address saved."); onAdded(); onChange(addr.id); setAdding(false); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not save address."),
  });

  return (
    <div className="space-y-3">
      {addresses.map((a) => (
        <button key={a.id} onClick={() => onChange(a.id)}
          className={cn("flex w-full flex-col rounded-xl border p-3 text-left text-sm", value === a.id ? "border-primary bg-primary/5" : "hover:bg-muted/50")}>
          <span className="font-medium">{a.label}</span>
          <span className="text-muted-foreground">{[a.line1, a.suburb, a.city, a.postal_code].filter(Boolean).join(", ")}</span>
        </button>
      ))}

      {adding ? (
        <div className="space-y-3 rounded-xl border border-dashed p-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Label</Label><Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Suburb (optional)</Label><Input value={form.suburb} onChange={(e) => setForm({ ...form, suburb: e.target.value })} /></div>
          </div>
          <div className="space-y-1.5"><Label>Address line</Label><Input value={form.line1} onChange={(e) => setForm({ ...form, line1: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>City</Label><CitySelect value={form.city} onChange={(v) => setForm({ ...form, city: v })} /></div>
            <div className="space-y-1.5"><Label>Postal code (optional)</Label><Input value={form.postal_code} onChange={(e) => setForm({ ...form, postal_code: e.target.value })} /></div>
          </div>
          <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending || !form.line1 || !form.city}>Save address</Button>
        </div>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setAdding(true)}>+ Add new address</Button>
      )}
    </div>
  );
}

/** Contact + address capture for guests booking without an account. */
function GuestDetailsStep({
  guest, setGuest, addr, setAddr,
}: {
  guest: { name: string; email: string; phone: string };
  setGuest: (g: { name: string; email: string; phone: string }) => void;
  addr: { label: string; line1: string; line2: string; suburb: string; city: string; postal_code: string; access_instructions: string };
  setAddr: (a: { label: string; line1: string; line2: string; suburb: string; city: string; postal_code: string; access_instructions: string }) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-primary/5 p-3 text-sm text-muted-foreground">
        No account needed — we&apos;ll email you a link to view or change your booking. Already have an account?{" "}
        <Link href="/login?next=/book" className="font-medium text-primary underline">Sign in</Link>.
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label>Full name</Label><Input value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} placeholder="Jane Smith" /></div>
        <div className="space-y-1.5"><Label>Phone (optional)</Label><Input value={guest.phone} onChange={(e) => setGuest({ ...guest, phone: e.target.value })} placeholder="+64 21 …" /></div>
      </div>
      <div className="space-y-1.5"><Label>Email</Label><Input type="email" value={guest.email} onChange={(e) => setGuest({ ...guest, email: e.target.value })} placeholder="you@example.com" /></div>

      <div className="border-t pt-4">
        <p className="mb-3 text-sm font-medium">Where should we clean?</p>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Address line</Label><Input value={addr.line1} onChange={(e) => setAddr({ ...addr, line1: e.target.value })} placeholder="10 Queen Street" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Suburb (optional)</Label><Input value={addr.suburb} onChange={(e) => setAddr({ ...addr, suburb: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>City</Label><CitySelect value={addr.city} onChange={(v) => setAddr({ ...addr, city: v })} /></div>
          </div>
          <div className="space-y-1.5"><Label>Postal code (optional)</Label><Input value={addr.postal_code} onChange={(e) => setAddr({ ...addr, postal_code: e.target.value })} placeholder="e.g. 3330" /></div>
          <div className="space-y-1.5"><Label>Access instructions (optional)</Label><Input value={addr.access_instructions} onChange={(e) => setAddr({ ...addr, access_instructions: e.target.value })} placeholder="Gate code, parking, pets…" /></div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string }) {
  return <div className="flex justify-between gap-6"><span className="shrink-0 text-muted-foreground">{label}</span><span className="text-right font-medium">{value ?? "—"}</span></div>;
}

export default function BookPage() {
  return <Suspense><Wizard /></Suspense>;
}
