"use client";

import { RecipientField } from "@/components/admin/recipient-field";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { apiGetPage, apiSend, ApiError, type PaginationMeta } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SentEmail } from "@/lib/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Mail, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export default function AdminMailPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState("compose");

  const [to, setTo] = useState<string[]>([]);
  const [cc, setCc] = useState<string[]>([]);
  const [showCc, setShowCc] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  const send = useMutation({
    mutationFn: () => apiSend<SentEmail>("post", "admin/mail", { to, cc: showCc ? cc : [], subject, body }),
    onSuccess: () => {
      toast.success("Email sent.");
      setTo([]); setCc([]); setShowCc(false); setSubject(""); setBody("");
      qc.invalidateQueries({ queryKey: ["admin", "mail", "sent"] });
      setTab("sent");
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not send the email."),
  });

  const canSend = to.length > 0 && subject.trim().length > 0 && body.trim().length > 0 && !send.isPending;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Email"
        subtitle="Compose and send email from the dashboard, and review what's already gone out."
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="compose"><Mail className="mr-1.5 h-4 w-4" /> Compose</TabsTrigger>
          <TabsTrigger value="sent"><Send className="mr-1.5 h-4 w-4" /> Sent</TabsTrigger>
        </TabsList>

        <TabsContent value="compose">
          <Card className="rounded-2xl">
            <CardContent className="space-y-4 pt-6">
              <RecipientField id="to" label="To" values={to} onChange={setTo} />

              {showCc ? (
                <RecipientField id="cc" label="Cc" values={cc} onChange={setCc} />
              ) : (
                <button
                  type="button"
                  onClick={() => setShowCc(true)}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  + Add Cc
                </button>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="subject">Subject</Label>
                <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject line" maxLength={255} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="body">Message</Label>
                <Textarea
                  id="body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write your message…"
                  rows={12}
                  className="resize-y"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  Sent from your LuxeShine mailbox. Replies come back to that inbox.
                </p>
                <Button onClick={() => send.mutate()} disabled={!canSend}>
                  <Send className="h-4 w-4" /> {send.isPending ? "Sending…" : "Send email"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sent">
          <SentList />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SentList() {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin", "mail", "sent", page],
    queryFn: () => apiGetPage<SentEmail>("admin/mail", { params: { page, per_page: 15 } }),
  });
  const [openId, setOpenId] = useState<number | null>(null);

  const items = data?.data ?? [];
  const meta = data?.meta as PaginationMeta | undefined;

  if (isLoading) {
    return <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">Loading sent emails…</div>;
  }
  if (isError) {
    return (
      <div className="rounded-2xl border bg-card p-8 text-center text-sm">
        <p className="text-muted-foreground">Could not load sent emails.</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>Retry</Button>
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border bg-card p-10 text-center text-sm text-muted-foreground">
        <Mail className="h-6 w-6" />
        <p>No emails sent yet.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="divide-y rounded-2xl border bg-card">
        {items.map((m) => {
          const open = openId === m.id;
          return (
            <div key={m.id} className="p-4">
              <button
                type="button"
                onClick={() => setOpenId(open ? null : m.id)}
                className="flex w-full items-start gap-3 text-left"
              >
                {m.status === "sent" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{m.subject}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(m.sent_at ?? m.created_at)}</span>
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    To: {m.to.join(", ")}{m.cc.length ? ` · Cc: ${m.cc.join(", ")}` : ""}
                  </p>
                </div>
              </button>

              {open ? (
                <div className="mt-3 space-y-2 border-t pt-3 text-sm">
                  <div className="grid gap-1 text-xs text-muted-foreground">
                    <span><span className="font-medium text-foreground">To:</span> {m.to.join(", ")}</span>
                    {m.cc.length ? <span><span className="font-medium text-foreground">Cc:</span> {m.cc.join(", ")}</span> : null}
                    {m.sender_name ? <span><span className="font-medium text-foreground">From:</span> {m.sender_name}</span> : null}
                  </div>
                  <p className="whitespace-pre-wrap rounded-lg bg-muted/40 p-3">{m.body}</p>
                  {m.status === "failed" ? (
                    <p className={cn("rounded-lg bg-red-50 p-2 text-xs text-red-700")}>
                      Delivery failed: {m.error ?? "unknown error"}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {meta && meta.last_page > 1 ? (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>Page {meta.current_page} of {meta.last_page}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon" disabled={page >= meta.last_page} onClick={() => setPage((p) => p + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
