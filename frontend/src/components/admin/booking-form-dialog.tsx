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
import { Textarea } from "@/components/ui/textarea";
import { useCurrency } from "@/hooks/use-settings";
import { apiGet, apiSend, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Address, Booking, BookingType, Customer, PriceType, Service } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CustomerPicker } from "@/components/admin/customer-picker";
import { formatDate } from "@/lib/format";
import { CalendarCheck2, ClipboardCheck, Home, LogIn, LogOut, MapPin, Minus, Plus, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

interface EligibleCleaner {
  id: number;
  name: string;
  rating_avg: number;
  eligible: boolean;
  reasons: string[];
}

/** Airbnb / iCal stay a booking is being created for (shown as a banner). */
export interface BookingJobContext {
  property: string;
  location?: string | null;
  guest?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
}

export function BookingFormDialog({
  open,
  onOpenChange,
  initialDate,
  initialNotes,
  initialCustomerId,
  jobContext,
  initialJobNotes,
  initialType,
  calendarEventId,
  initialFixedRate,
  editBooking,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialDate?: string;
  /** Prefilled customer notes, e.g. the property a turnover clean is for. */
  initialNotes?: string;
  /** Preselect a customer (e.g. the owner linked to an Airbnb listing). */
  initialCustomerId?: number | null;
  jobContext?: BookingJobContext | null;
  /** Internal job notes to prefill (e.g. notes saved on an Airbnb stay). */
  initialJobNotes?: string | null;
  initialType?: BookingType;
  /** When set, the booking is created by converting this Airbnb/iCal stay. */
  calendarEventId?: number | null;
  /** The feed's agreed flat turnover price, prefilled as the fixed price. */
  initialFixedRate?: number | null;
  /** When set, the dialog edits this existing booking instead of creating one. */
  editBooking?: Booking | null;
}) {
  const isEdit = !!editBooking;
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

  /** Clamp a duration (hours) to the allowed 0.5–24h range, rounded to half hours. */
  const clampDuration = (hours: number): number => Math.min(24, Math.max(0.5, Math.round(hours * 2) / 2));
  /** Current duration shifted by `delta` hours and clamped — for the +/- steppers. */
  const adjustDuration = (delta: number): number => clampDuration((Number(duration) || 0) + delta);
  const setDurationValue = (hours: number): void => { setDuration(String(clampDuration(hours))); setDurationTouched(true); };
  const [cleanerIds, setCleanerIds] = useState<number[]>([]);
  const [notes, setNotes] = useState("");
  const [jobNotes, setJobNotes] = useState("");
  const [bookingType, setBookingType] = useState<BookingType>("work");
  const [priceType, setPriceType] = useState<PriceType>("fixed");
  const [customPrice, setCustomPrice] = useState("");
  const [priceTouched, setPriceTouched] = useState(false);
  const [allowOverride, setAllowOverride] = useState(false);
  const isQuote = bookingType === "quote";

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

  // Keep hours in sync with the selected services until the admin edits it (quote visits default to 1h).
  useEffect(() => {
    if (durationTouched) return;
    if (isQuote) setDuration("1");
    else if (sumDefaultHours > 0) setDuration(String(sumDefaultHours));
  }, [sumDefaultHours, durationTouched, isQuote]);

  useEffect(() => {
    if (open && !editBooking) {
      setDate(initialDate ?? "");
      if (initialNotes) setNotes(initialNotes);
      if (initialJobNotes) setJobNotes(initialJobNotes);
      setBookingType(initialType ?? "work");
      // Prefill the feed's agreed flat turnover price for a converted stay.
      if (initialFixedRate != null) {
        setPriceType("fixed");
        setCustomPrice(String(initialFixedRate));
        setPriceTouched(true);
      }
    }
  }, [open, editBooking, initialDate, initialNotes, initialJobNotes, initialType, initialFixedRate]);

  // Prefill every field from the booking being edited. durationTouched /
  // priceTouched are set so the service-sync effects don't overwrite the saved
  // duration and price with freshly-computed defaults.
  useEffect(() => {
    if (!open || !editBooking) return;
    setCustomerId(String(editBooking.customer_id));
    setServiceIds(
      editBooking.services?.length
        ? editBooking.services.map((s) => s.id)
        : editBooking.service_id
          ? [editBooking.service_id]
          : [],
    );
    setAddressId(editBooking.address_id ? String(editBooking.address_id) : "");
    setDate(editBooking.scheduled_date);
    setStartTime(editBooking.start_time);
    setDuration(String(editBooking.duration_hours));
    setDurationTouched(true);
    setBookingType(editBooking.booking_type ?? "work");
    setPriceType(editBooking.price_type ?? "hourly");
    setCustomPrice(editBooking.total_price ? String(editBooking.total_price) : "");
    setPriceTouched(true);
    setNotes(editBooking.customer_notes ?? "");
    setJobNotes(editBooking.internal_notes ?? "");
  }, [open, editBooking]);

  // Start fresh each time the dialog closes so a previous job's prefill never leaks into the next one.
  useEffect(() => {
    if (!open) reset();
  }, [open]);

  // Preselect the linked customer when opened from a property calendar.
  const linkedCustomer = useQuery({
    queryKey: ["admin", "customer", initialCustomerId],
    queryFn: () => apiGet<Customer>(`admin/customers/${initialCustomerId}`),
    enabled: open && !!initialCustomerId,
  });
  useEffect(() => {
    if (open && linkedCustomer.data && !customer) {
      setCustomer(linkedCustomer.data);
      setCustomerId(String(linkedCustomer.data.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, linkedCustomer.data]);

  // When converting an Airbnb/iCal stay into a job, preselect the "Airbnb"
  // service by default so the office doesn't pick it every turnover.
  useEffect(() => {
    if (!open || editBooking || !calendarEventId) return;
    if (serviceIds.length > 0 || !services.data?.length) return;
    const airbnb = services.data.find((s) => /air\s*bnb/i.test(s.name));
    if (airbnb) setServiceIds([airbnb.id]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editBooking, calendarEventId, services.data]);

  // Default to the customer's primary address once their addresses load.
  useEffect(() => {
    if (!addressId && addresses.data?.length) {
      const def = addresses.data.find((a) => a.is_default) ?? addresses.data[0];
      setAddressId(String(def.id));
    }
  }, [addresses.data, addressId]);

  const price = useMemo(() => {
    const d = Number(duration || 0);
    if (Math.abs(d - sumDefaultHours) < 0.001) return sumLineTotals;
    return blendedRate * d;
  }, [duration, sumDefaultHours, sumLineTotals, blendedRate]);

  // Keep the editable price mirrored to the computed figure until an admin edits
  // it (or chooses the price-on-completion mode, where there is no amount yet).
  useEffect(() => {
    if (priceTouched || isQuote || priceType === "tbd") return;
    setCustomPrice(price > 0 ? String(Math.round(price * 100) / 100) : "");
  }, [price, priceTouched, priceType, isQuote]);

  const eligible = useQuery({
    queryKey: ["admin", "available-cleaners", serviceIds, date, startTime, duration],
    queryFn: () =>
      apiGet<EligibleCleaner[]>("admin/available-cleaners", {
        params: { service_ids: serviceIds, date, start_time: startTime, duration, show_all: true },
      }),
    enabled: open && serviceIds.length > 0 && !!date && !!startTime && !!duration,
  });

  // Drop any selected cleaner who becomes ineligible as the slot changes — unless
  // the admin has chosen to override eligibility and assign anyway.
  useEffect(() => {
    if (!eligible.data || allowOverride) return;
    const ok = new Set(eligible.data.filter((c) => c.eligible).map((c) => c.id));
    setCleanerIds((ids) => ids.filter((id) => ok.has(id)));
  }, [eligible.data, allowOverride]);

  const create = useMutation({
    mutationFn: () => {
      const payload = {
        customer_id: Number(customerId),
        service_ids: serviceIds,
        address_id: addressId ? Number(addressId) : null,
        cleaner_ids: cleanerIds,
        allow_unavailable: allowOverride,
        scheduled_date: date,
        start_time: startTime,
        duration_hours: Number(duration),
        customer_notes: notes || null,
        internal_notes: jobNotes || null,
        booking_type: bookingType,
        price_type: isQuote ? undefined : priceType,
        total_price: isQuote || priceType === "tbd" || customPrice === "" ? null : Number(customPrice),
      };
      // Converting an Airbnb/iCal stay links the new job back to the stay.
      return calendarEventId
        ? apiSend("post", `admin/calendar-events/${calendarEventId}/convert`, payload)
        : apiSend("post", "admin/bookings", payload);
    },
    onSuccess: () => {
      toast.success(isQuote ? "Quote visit booked." : "Booking created.");
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
      qc.invalidateQueries({ queryKey: ["admin", "calendars"] });
      onOpenChange(false);
      reset();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not create booking."),
  });

  const update = useMutation({
    mutationFn: () =>
      apiSend("patch", `admin/bookings/${editBooking!.id}`, {
        service_ids: serviceIds,
        address_id: addressId ? Number(addressId) : null,
        scheduled_date: date,
        start_time: startTime,
        duration_hours: Number(duration),
        customer_notes: notes || null,
        internal_notes: jobNotes || null,
        booking_type: bookingType,
        price_type: isQuote ? undefined : priceType,
        total_price: isQuote || priceType === "tbd" || customPrice === "" ? null : Number(customPrice),
      }),
    onSuccess: () => {
      toast.success("Booking updated.");
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "schedule"] });
      qc.invalidateQueries({ queryKey: ["admin", "booking", editBooking!.id] });
      onOpenChange(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not update booking."),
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
    setJobNotes("");
    setBookingType("work");
    setPriceType("fixed");
    setCustomPrice("");
    setPriceTouched(false);
    setAllowOverride(false);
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
          <DialogTitle>{isEdit ? `Edit booking${editBooking?.reference ? ` ${editBooking.reference}` : ""}` : jobContext ? "Create booking for this job" : isQuote ? "Book a quote visit" : "New booking"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update this booking's services, schedule, price and notes. Use Assign on the booking panel to change cleaners."
              : jobContext
                ? "Turn this stay into a cleaning job and assign it to your staff."
                : isQuote
                  ? "Send the team to the customer's site to look and estimate a quotation."
                  : "Create a booking on behalf of a customer."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Booking type">
          {([
            { value: "work", title: "Work", desc: "Cleaning job to carry out", Icon: Sparkles },
            { value: "quote", title: "Quote visit", desc: "Site visit to estimate a quote", Icon: ClipboardCheck },
          ] as const).map(({ value, title, desc, Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={bookingType === value}
              onClick={() => { setBookingType(value); setDurationTouched(false); }}
              className={cn(
                "flex items-start gap-2 rounded-xl border p-3 text-left transition-colors",
                bookingType === value ? (value === "quote" ? "border-violet-500 bg-violet-50" : "border-primary bg-primary/5") : "hover:bg-muted/50",
              )}
            >
              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", value === "quote" ? "text-violet-600" : "text-primary")} />
              <span>
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block text-xs text-muted-foreground">{desc}</span>
              </span>
            </button>
          ))}
        </div>

        {jobContext ? (
          <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-sm">
            <p className="flex items-center gap-1.5 font-semibold"><Home className="h-4 w-4 text-teal-700" />{jobContext.property}</p>
            {jobContext.location ? <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{jobContext.location}</p> : null}
            {jobContext.guest ? <p className="text-xs text-muted-foreground">Guest: {jobContext.guest}</p> : null}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-white px-2.5 py-1.5">
                <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700"><LogIn className="h-3 w-3" />Check-in</p>
                <p className="font-medium">{jobContext.checkIn ? formatDate(jobContext.checkIn, "EEE d MMM") : "—"}</p>
              </div>
              <div className="rounded-lg bg-white px-2.5 py-1.5">
                <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-rose-700"><LogOut className="h-3 w-3" />Checkout</p>
                <p className="font-medium">{jobContext.checkOut ? formatDate(jobContext.checkOut, "EEE d MMM") : "—"}</p>
              </div>
            </div>
            <p className="flex items-center gap-1 text-xs text-teal-800"><CalendarCheck2 className="h-3.5 w-3.5" />Clean date is set to the checkout day — change it below if needed.</p>
          </div>
        ) : null}

        <div className="space-y-4">
          <Field label="Customer">
            {isEdit ? (
              <div className="rounded-xl border bg-muted/40 px-3 py-2 text-sm">
                <span className="font-medium">{editBooking?.customer?.name ?? "Customer"}</span>
                {editBooking?.customer?.phone ? <span className="text-muted-foreground"> · {editBooking.customer.phone}</span> : null}
                <span className="block text-xs text-muted-foreground">The customer can&apos;t be changed on an existing booking.</span>
              </div>
            ) : (
              <CustomerPicker
                enabled={open}
                value={customer}
                onChange={(c) => { setCustomer(c); setCustomerId(c ? String(c.id) : ""); setAddressId(""); }}
              />
            )}
          </Field>

          <Field label={`${isQuote ? "Services to quote for" : "Services"}${serviceIds.length ? ` (${serviceIds.length} selected)` : ""}`}>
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
              {addresses.isLoading ? (
                <p className="px-1 text-sm text-muted-foreground">Loading addresses…</p>
              ) : !addresses.data?.length ? (
                <p className="rounded-xl border border-dashed px-3 py-2 text-sm text-muted-foreground">This customer has no saved address — add one from Customers → Edit.</p>
              ) : (
                <div className="space-y-1.5">
                  {addresses.data.map((a) => {
                    const checked = addressId === String(a.id);
                    return (
                      <label
                        key={a.id}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors",
                          checked ? "border-primary bg-primary/5" : "hover:bg-muted/50",
                        )}
                      >
                        <input
                          type="radio"
                          name="booking-address"
                          className="mt-1 h-4 w-4 accent-primary"
                          checked={checked}
                          onChange={() => setAddressId(String(a.id))}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 font-medium">
                            <MapPin className="h-3.5 w-3.5 text-muted-foreground" />{a.label}
                            {a.is_default ? <span className="rounded-full bg-muted px-1.5 text-[10px] font-medium text-muted-foreground">Default</span> : null}
                          </span>
                          <span className="block text-muted-foreground">{fullAddress(a)}</span>
                          {a.access_instructions ? <span className="mt-0.5 block text-xs text-amber-700">Access: {a.access_instructions}</span> : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </Field>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Date" className="col-span-2 sm:col-span-1">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Start (24h)">
              <Input type="time" step={900} value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </Field>
            <Field label="Work duration">
              <div className="flex items-stretch rounded-md border">
                <button
                  type="button"
                  aria-label="Decrease duration"
                  className="flex w-9 items-center justify-center rounded-l-md text-muted-foreground transition-colors hover:bg-muted disabled:opacity-40"
                  disabled={adjustDuration(0) <= 0.5}
                  onClick={() => setDurationValue(adjustDuration(-0.5))}
                >
                  <Minus className="h-4 w-4" />
                </button>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="24"
                  value={duration}
                  onChange={(e) => { setDuration(e.target.value); setDurationTouched(true); }}
                  className="w-full border-x bg-transparent text-center text-sm tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  aria-label="Increase duration"
                  className="flex w-9 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:bg-muted disabled:opacity-40"
                  disabled={adjustDuration(0) >= 24}
                  onClick={() => setDurationValue(adjustDuration(0.5))}
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Quick set:</span>
            {[1, 1.5, 2, 3, 4, 6, 8].map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setDurationValue(h)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  Number(duration) === h ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
              >
                {h}h
              </button>
            ))}
          </div>

          {selectedServices.length > 0 && isQuote ? (
            <div className="rounded-xl bg-primary/5 px-3 py-2 text-sm">
              {selectedServices.length > 1 ? (
                <span className="text-muted-foreground">{selectedServices.length} services · {sumDefaultHours}h suggested · </span>
              ) : null}
              Quote visit: <span className="font-semibold">free</span> <span className="text-muted-foreground">· job would be about {currency(sumLineTotals)} at standard rates</span>
            </div>
          ) : null}

          {!isQuote ? (
            <Field label="Pricing">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Pricing mode">
                {([
                  { value: "hourly", label: "Hourly", hint: "Rate × hours" },
                  { value: "fixed", label: "Fixed", hint: "Flat price" },
                  { value: "estimate", label: "Estimate", hint: "Not final" },
                  { value: "tbd", label: "On completion", hint: "Price later" },
                ] as const).map(({ value, label, hint }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={priceType === value}
                    onClick={() => { setPriceType(value); setPriceTouched(false); }}
                    className={cn(
                      "rounded-xl border px-2 py-2 text-left transition-colors",
                      priceType === value ? "border-primary bg-primary/5" : "hover:bg-muted/50",
                    )}
                  >
                    <span className="block text-sm font-semibold">{label}</span>
                    <span className="block text-[11px] text-muted-foreground">{hint}</span>
                  </button>
                ))}
              </div>
              {priceType === "tbd" ? (
                <p className="mt-2 rounded-xl border border-dashed px-3 py-2 text-sm text-muted-foreground">
                  No price set now. You&apos;ll enter the final amount when the job is marked complete.
                </p>
              ) : (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">Total price</span>
                  <Input
                    type="number" step="0.01" min="0" className="max-w-[160px]"
                    value={customPrice}
                    onChange={(e) => { setCustomPrice(e.target.value); setPriceTouched(true); }}
                    placeholder={String(Math.round(price * 100) / 100)}
                  />
                  {priceType === "estimate" ? <span className="text-xs text-muted-foreground">shown as &quot;estimated&quot;</span> : null}
                  {priceType === "hourly" && !priceTouched ? <span className="text-xs text-muted-foreground">auto from rate × hours</span> : null}
                </div>
              )}
            </Field>
          ) : null}

          {isEdit ? null : (
          <Field label={`${isQuote ? "Who will visit" : "Cleaners"}${cleanerIds.length ? ` (${cleanerIds.length} assigned)` : ""}`}>
            {serviceIds.length === 0 || !date ? (
              <p className="rounded-xl border border-dashed px-3 py-2 text-sm text-muted-foreground">Pick service(s) and a date to see available cleaners.</p>
            ) : eligible.isLoading ? (
              <p className="px-1 text-sm text-muted-foreground">Checking availability…</p>
            ) : (
              <>
                <label className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox checked={allowOverride} onCheckedChange={(c) => setAllowOverride(Boolean(c))} />
                  Assign anyway — ignore working hours / skills / availability checks
                </label>
                <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border p-1">
                  {eligible.data?.map((c) => {
                    const checked = cleanerIds.includes(c.id);
                    const selectable = c.eligible || allowOverride;
                    return (
                      <label
                        key={c.id}
                        className={cn(
                          "flex items-center gap-3 rounded-lg px-2.5 py-2.5 text-sm sm:py-2 transition-colors",
                          selectable ? "cursor-pointer hover:bg-muted/50" : "cursor-not-allowed opacity-60",
                          checked && "bg-primary/5",
                        )}
                      >
                        <Checkbox checked={checked} disabled={!selectable} onCheckedChange={() => selectable && toggleCleaner(c.id)} />
                        <span className="flex-1">{c.name}</span>
                        <span className={cn("text-xs", c.eligible ? "text-muted-foreground" : "text-amber-600")}>{c.eligible ? `★ ${c.rating_avg}` : c.reasons[0] ?? "ineligible"}</span>
                      </label>
                    );
                  })}
                  {eligible.data?.length === 0 ? <p className="px-2 py-1 text-sm text-muted-foreground">No cleaners found.</p> : null}
                </div>
                {!allowOverride && eligible.data && eligible.data.every((c) => !c.eligible) && eligible.data.length > 0 ? (
                  <p className="mt-1.5 text-xs text-amber-600">No cleaner is eligible for this slot. Tick &quot;Assign anyway&quot; to override.</p>
                ) : null}
              </>
            )}
          </Field>
          )}

          <Field label="Customer notes">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Access, pets, parking…" />
          </Field>

          <Field label="Job notes (internal — staff only)">
            <Textarea value={jobNotes} onChange={(e) => setJobNotes(e.target.value)} placeholder={isQuote ? "What to look at, measurements to take…" : "Instructions for the team, supplies to bring…"} />
          </Field>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!canSubmit || (isEdit ? update.isPending : create.isPending)} onClick={() => (isEdit ? update.mutate() : create.mutate())}>
            {isEdit
              ? update.isPending ? "Saving…" : "Save changes"
              : create.isPending ? "Creating…" : isQuote ? "Book quote visit" : "Create booking"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function fullAddress(a: Address): string {
  return [a.line1, a.line2, a.suburb, a.city, a.postal_code].filter((part) => part && part.trim()).join(", ");
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}
