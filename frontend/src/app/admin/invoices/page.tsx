"use client";

import { InvoiceStatusBadge } from "@/components/admin/invoice-editor";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { EmptyState, LoadingRows } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCurrency } from "@/hooks/use-settings";
import { apiGetPage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { Invoice } from "@/lib/types";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function AdminInvoicesPage() {
  const router = useRouter();
  const currency = useCurrency();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const params = { page, per_page: 15, ...(search ? { search } : {}) };
  const list = useQuery({ queryKey: ["admin", "invoices", params], queryFn: () => apiGetPage<Invoice>("admin/invoices", { params }) });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Invoices"
        subtitle={list.data ? `${list.data.meta.total} invoices` : undefined}
        actions={<Button asChild><Link href="/admin/invoices/new"><Plus className="h-4 w-4" /> New invoice</Link></Button>}
      />

      <Input placeholder="Search by invoice number, customer or PO…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="sm:max-w-sm" />

      {list.isLoading ? (
        <LoadingRows />
      ) : list.data && list.data.data.length === 0 ? (
        <EmptyState title="No invoices yet" description="Create one here, or from a booking's detail panel." icon={FileText} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Issued</TableHead>
                <TableHead>Due</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">PDF</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data!.data.map((inv) => (
                <TableRow key={inv.id} className="cursor-pointer" onClick={() => router.push(`/admin/invoices/${inv.id}`)}>
                  <TableCell className="font-medium">{inv.number}</TableCell>
                  <TableCell>{inv.customer_name}</TableCell>
                  <TableCell className="text-sm">{formatDate(inv.issue_date)}</TableCell>
                  <TableCell className="text-sm">{formatDate(inv.due_date)}</TableCell>
                  <TableCell className="text-right">{currency(inv.total)}</TableCell>
                  <TableCell className="text-right">{currency(inv.balance_due)}</TableCell>
                  <TableCell><InvoiceStatusBadge status={inv.display_status} /></TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => { e.stopPropagation(); window.open(`/bff/admin/invoices/${inv.id}/pdf`, "_blank"); }}
                    >
                      <Download className="h-3.5 w-3.5" /> PDF
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Pagination meta={list.data?.meta} onPage={setPage} />
    </div>
  );
}
