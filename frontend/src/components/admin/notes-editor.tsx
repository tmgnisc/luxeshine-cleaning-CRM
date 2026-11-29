"use client";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { apiSend, ApiError } from "@/lib/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, StickyNote } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

/**
 * Inline notes box with an explicit Save button. Used for notes on Airbnb
 * stays and internal job notes on bookings.
 */
export function NotesEditor({
  label = "Notes",
  value,
  placeholder,
  save,
  invalidate,
}: {
  label?: string;
  value: string | null | undefined;
  placeholder?: string;
  /** Persist the new notes. */
  save: (notes: string | null) => Promise<unknown>;
  /** Query keys to refresh after saving. */
  invalidate: readonly (readonly unknown[])[];
}) {
  const qc = useQueryClient();
  const [text, setText] = useState(value ?? "");
  useEffect(() => setText(value ?? ""), [value]);
  const dirty = (value ?? "") !== text;

  const mutation = useMutation({
    mutationFn: () => save(text.trim() === "" ? null : text),
    onSuccess: () => {
      toast.success("Notes saved.");
      invalidate.forEach((queryKey) => qc.invalidateQueries({ queryKey: [...queryKey] }));
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not save notes."),
  });

  return (
    <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-800"><StickyNote className="h-3.5 w-3.5" />{label}</p>
      <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className="bg-white" />
      <div className="flex justify-end">
        <Button size="sm" variant={dirty ? "default" : "outline"} disabled={!dirty || mutation.isPending} onClick={() => mutation.mutate()}>
          {mutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : !dirty && value ? <Check className="h-3.5 w-3.5" /> : null}
          {dirty ? "Save notes" : value ? "Saved" : "Save notes"}
        </Button>
      </div>
    </div>
  );
}

export const saveStayNotes = (eventId: number) => (notes: string | null) =>
  apiSend("patch", `admin/calendar-events/${eventId}/notes`, { notes });

export const saveJobNotes = (bookingId: number) => (notes: string | null) =>
  apiSend("patch", `admin/bookings/${bookingId}`, { internal_notes: notes });
