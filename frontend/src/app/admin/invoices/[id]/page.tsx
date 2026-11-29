"use client";

import { InvoiceEditor } from "@/components/admin/invoice-editor";
import { use } from "react";

export default function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <InvoiceEditor key={id} invoiceId={Number(id)} />;
}
