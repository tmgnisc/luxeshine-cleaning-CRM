"use client";

import { BookingFormDialog } from "@/components/admin/booking-form-dialog";
import { CustomerFormDialog } from "@/components/admin/customer-form-dialog";
import { BulkActionBar } from "@/components/shared/bulk-action-bar";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { BookingStatusBadge } from "@/components/shared/status-badge";
import { EmptyState, LoadingRows } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBulkSelect } from "@/hooks/use-bulk-select";
import { useCurrency } from "@/hooks/use-settings";
import { apiGetPage, apiSend, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { Booking, BulkDeleteResult, Customer } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CalendarPlus, ClipboardCheck, Download, FileText, Mail, Pencil, Plus, Users } from "lucide-react";
import type { BookingType } from "@/lib/types";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

const SORT_OPTIONS = [
  { value: "-created_at", label: "Newest first" },
  { value: "created_at", label: "Oldest first" },
  { value: "name", label: "Name A–Z" },
  { value: "-name", label: "Name Z–A" },
  { value: "-bookings_count", label: "Most bookings" },
  { value: "-lifetime_spend", label: "Highest spend" },
];

export default function AdminCustomersPage() {
  const qc = useQueryClient();
  const currency = useCurrency();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("-created_at");
  const [showNew, setShowNew] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [bookFor, setBookFor] = useState<{ customerId: number; type: BookingType } | null>(null);
  const [historyFor, setHistoryFor] = useState<Customer | null>(null);

  const params = { page, per_page: 15, sort, ...(search ? { search } : {}) };
  const list = useQuery({ queryKey: ["admin", "customers", params], queryFn: () => apiGetPage<Customer>("admin/customers", { params }) });

  const exportCsv = () => {
    const qs = new URLSearchParams();
    if (search) qs.set("search", search);
    window.open(`/bff/admin/customers/export?${qs.toString()}`, "_blank");
  };

  const rows = list.data?.data ?? [];
  const bulk = useBulkSelect(rows.map((c) => c.id));
  const bulkDelete = useMutation({
    mutationFn: () => apiSend<BulkDeleteResult>("post", "admin/customers/bulk-delete", { ids: bulk.ids }),
    onSuccess: (res) => {
      toast.success(`Removed ${res.deleted} customer${res.deleted === 1 ? "" : "s"}.`);
      bulk.clear();
      qc.invalidateQueries({ queryKey: ["admin", "customers"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not delete selection."),
  });

  const resendInvite = useMutation({
    mutationFn: (id: number) => apiSend<null>("post", `admin/customers/${id}/resend-invite`),
    onSuccess: () => toast.success("Activation link sent to the customer."),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not send the activation link."),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        subtitle={list.data ? `${list.data.meta.total} registered customers` : undefined}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" onClick={exportCsv}><Download className="h-4 w-4" /> Export CSV</Button>
            <Button onClick={() => setShowNew(true)}><Plus className="h-4 w-4" /> Add customer</Button>
          </div>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input placeholder="Search by name, any email or phone, or NZBN…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="sm:max-w-sm" />
        <Select value={sort} onValueChange={(v) => { setSort(v); setPage(1); }}>
          <SelectTrigger className="sm:w-48" aria-label="Sort customers"><SelectValue /></SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {list.isLoading ? (
        <LoadingRows />
      ) : list.data && list.data.data.length === 0 ? (
        <EmptyState title="No customers found" icon={Users} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={bulk.allOnPageSelected ? true : bulk.someOnPageSelected ? "indeterminate" : false}
                    onCheckedChange={() => bulk.toggleAll()}
                    aria-label="Select all"
                  />
                </TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Since</TableHead>
                <TableHead>Bookings</TableHead>
                <TableHead>Lifetime spend</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data!.data.map((c) => (
                <TableRow key={c.id} data-state={bulk.isSelected(c.id) ? "selected" : undefined}>
                  <TableCell>
                    <Checkbox
                      checked={bulk.isSelected(c.id)}
                      onCheckedChange={() => bulk.toggle(c.id)}
                      aria-label={`Select ${c.name}`}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <PersonAvatar name={c.name} />
                      <div className="min-w-0">
                        <span className="flex items-center gap-1.5 font-medium">
                          {c.name}
                          {c.entity_type === "company" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                              <Building2 className="h-3 w-3" /> Company
                            </span>
                          ) : null}
                        </span>
                        {c.contact_person || c.nzbn ? (
                          <span className="block text-xs text-muted-foreground">
                            {[c.contact_person, c.nzbn ? `NZBN ${c.nzbn}` : null].filter(Boolean).join(" · ")}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {c.email}<span className="block">{c.phone}</span>
                    {(c.additional_emails?.length ?? 0) + (c.additional_phones?.length ?? 0) > 0 ? (
                      <span
                        className="block text-xs text-primary"
                        title={[...(c.additional_emails ?? []), ...(c.additional_phones ?? [])].join("\n")}
                      >
                        +{(c.additional_emails?.length ?? 0) + (c.additional_phones?.length ?? 0)} more contact{(c.additional_emails?.length ?? 0) + (c.additional_phones?.length ?? 0) === 1 ? "" : "s"}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">{formatDate(c.customer_since)}</TableCell>
                  <TableCell>{c.bookings_count ?? 0}</TableCell>
                  <TableCell>{currency(c.lifetime_spend ?? 0)}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button size="sm" onClick={() => setBookFor({ customerId: c.id, type: "work" })} title="Create a booking for this customer">
                        <CalendarPlus className="h-3.5 w-3.5" /> Book
                      </Button>
                      <Button size="sm" variant="outline" className="border-violet-300 text-violet-700 hover:bg-violet-50" onClick={() => setBookFor({ customerId: c.id, type: "quote" })} title="Book a quote visit">
                        <ClipboardCheck className="h-3.5 w-3.5" /> Quote
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditing(c)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                      <Button size="sm" variant="outline" onClick={() => resendInvite.mutate(c.id)} disabled={resendInvite.isPending} title="Email this customer a fresh activation / set-password link"><Mail className="h-3.5 w-3.5" /> Resend link</Button>
                      <Button size="sm" variant="outline" onClick={() => setHistoryFor(c)}>History</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Pagination meta={list.data?.meta} onPage={setPage} />

      <BulkActionBar
        count={bulk.count}
        noun="customer"
        loading={bulkDelete.isPending}
        onClear={bulk.clear}
        onDelete={() => bulkDelete.mutate()}
      />

      {/* Create / edit dialogs */}
      <CustomerFormDialog
        open={showNew}
        onOpenChange={setShowNew}
        customer={null}
        onSaved={(c) => toast(`${c.name} added`, {
          description: "Book their first job now?",
          action: { label: "Create booking", onClick: () => setBookFor({ customerId: c.id, type: "work" }) },
          duration: 10000,
        })}
      />
      <BookingFormDialog
        open={bookFor !== null}
        onOpenChange={(o) => !o && setBookFor(null)}
        initialCustomerId={bookFor?.customerId}
        initialType={bookFor?.type}
      />
      <CustomerFormDialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} customer={editing} />

      {/* History drawer */}
      <CustomerHistorySheet customer={historyFor} onClose={() => setHistoryFor(null)} currency={currency} />
    </div>
  );
}

function CustomerHistorySheet({ customer, onClose, currency }: { customer: Customer | null; onClose: () => void; currency: (n: number) => string }) {
  const { data } = useQuery({
    queryKey: ["admin", "customer-bookings", customer?.id],
    queryFn: () => apiGetPage<Booking>(`admin/customers/${customer!.id}/bookings`, { params: { per_page: 50 } }),
    enabled: !!customer,
  });

  return (
    <Sheet open={customer !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader><SheetTitle>{customer?.name} · booking history</SheetTitle></SheetHeader>
        {customer ? (
          <Button asChild variant="outline" className="mt-3 w-full">
            <Link href={`/admin/invoices/new?customer=${customer.id}`}><FileText className="h-4 w-4" /> New invoice for {customer.name}</Link>
          </Button>
        ) : null}
        <div className="space-y-2 py-4">
          {data?.data.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No bookings yet.</p>
          ) : (
            data?.data.map((b) => (
              <div key={b.id} className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm">
                <div>
                  <span className="font-medium">{b.reference}</span>
                  <span className="block text-xs text-muted-foreground">{formatDate(b.scheduled_date)} · {b.service?.name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Link href={`/admin/invoices/new?booking=${b.id}`} className="text-xs font-medium text-primary hover:underline">Invoice</Link>
                  <span>{currency(b.total_price)}</span>
                  <BookingStatusBadge status={b.status} />
                </div>
              </div>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
