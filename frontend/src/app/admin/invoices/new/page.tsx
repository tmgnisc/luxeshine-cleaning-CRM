"use client";

import { InvoiceEditor } from "@/components/admin/invoice-editor";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

function NewInvoice() {
  const params = useSearchParams();
  const booking = Number(params.get("booking")) || undefined;
  const customer = Number(params.get("customer")) || undefined;
  return <InvoiceEditor key={`${booking}-${customer}`} prefillBookingId={booking} prefillCustomerId={customer} />;
}

export default function NewInvoicePage() {
  return (
    <Suspense fallback={null}>
      <NewInvoice />
    </Suspense>
  );
}
