import { redirect } from "next/navigation";

/**
 * Booking detail has no standalone page — it opens as a sheet over the
 * bookings list. Links that point at a booking by id (the "Open in admin"
 * button in booking emails, for example) land here and are forwarded to the
 * list, which reads ?focus=<id> and opens the detail sheet for that booking.
 */
export default async function AdminBookingRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/admin/bookings?focus=${encodeURIComponent(id)}`);
}
