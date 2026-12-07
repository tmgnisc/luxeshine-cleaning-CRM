import type { BookingStatus, VerificationStatus } from "@/lib/types";

type Tone = {
  label: string;
  className: string;
};

export const BOOKING_STATUS: Record<BookingStatus, Tone> = {
  pending: { label: "Pending", className: "bg-amber-100 text-amber-800 border-amber-200" },
  confirmed: { label: "Confirmed", className: "bg-blue-100 text-blue-800 border-blue-200" },
  in_progress: { label: "In progress", className: "bg-violet-100 text-violet-800 border-violet-200" },
  completed: { label: "Completed", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  cancelled: { label: "Cancelled", className: "bg-red-100 text-red-700 border-red-200" },
};

export const VERIFICATION_STATUS: Record<VerificationStatus, Tone> = {
  verified: { label: "Verified", className: "bg-green-100 text-green-800 border-green-200" },
  pending: { label: "Pending", className: "bg-amber-100 text-amber-800 border-amber-200" },
  rejected: { label: "Rejected", className: "bg-red-100 text-red-700 border-red-200" },
};

const ALL_STATUSES: BookingStatus[] = ["pending", "confirmed", "in_progress", "completed", "cancelled"];

/**
 * Statuses an admin may switch a booking to. Admins can move freely between any
 * status (e.g. to undo a mistaken cancellation), so every status offers all the
 * others; the backend still blocks confirming a booking with no cleaner assigned.
 */
export const NEXT_STATUSES: Record<BookingStatus, BookingStatus[]> = {
  pending: ALL_STATUSES.filter((s) => s !== "pending"),
  confirmed: ALL_STATUSES.filter((s) => s !== "confirmed"),
  in_progress: ALL_STATUSES.filter((s) => s !== "in_progress"),
  completed: ALL_STATUSES.filter((s) => s !== "completed"),
  cancelled: ALL_STATUSES.filter((s) => s !== "cancelled"),
};

export const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
