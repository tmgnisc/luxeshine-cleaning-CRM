"use client";

import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { apiGet } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { MailContact } from "@/lib/types";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Loader2, UserRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * A tag-style recipient input: the admin can type any email address (Enter,
 * comma or blur commits it) and also pick from existing customers & staff via
 * the type-ahead suggestions.
 */
export function RecipientField({
  id,
  label,
  values,
  onChange,
  placeholder = "name@example.com",
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [focused, setFocused] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 200);
    return () => clearTimeout(t);
  }, [term]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setFocused(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const contacts = useQuery({
    queryKey: ["admin", "mail", "contacts", debounced],
    queryFn: () => apiGet<MailContact[]>("admin/mail/contacts", { params: { search: debounced || undefined } }),
    enabled: focused,
    placeholderData: keepPreviousData,
  });

  const lower = new Set(values.map((v) => v.toLowerCase()));
  const suggestions = (contacts.data ?? [])
    .filter((c) => !lower.has(c.email.toLowerCase()))
    .filter((c) => {
      if (!debounced) return true;
      const q = debounced.toLowerCase();
      return c.email.toLowerCase().includes(q) || (c.name ?? "").toLowerCase().includes(q);
    })
    .slice(0, 8);

  const add = (email: string) => {
    const clean = email.trim().replace(/[,;]+$/, "");
    if (!clean) return;
    if (!EMAIL_RE.test(clean) || lower.has(clean.toLowerCase())) return;
    onChange([...values, clean]);
    setTerm("");
  };

  const remove = (email: string) => onChange(values.filter((v) => v !== email));

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === "Enter" || e.key === "," || e.key === ";") && term.trim()) {
      e.preventDefault();
      add(term);
    } else if (e.key === "Backspace" && !term && values.length) {
      remove(values[values.length - 1]);
    }
  };

  return (
    <div className="space-y-1.5" ref={wrapRef}>
      <Label htmlFor={id}>{label}</Label>
      <div
        className="relative flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border bg-background px-2 py-1.5 text-sm focus-within:ring-2 focus-within:ring-ring"
        onClick={() => inputRef.current?.focus()}
      >
        {values.map((email) => (
          <Badge key={email} variant="secondary" className="gap-1 pr-1 font-normal">
            {email}
            <button
              type="button"
              aria-label={`Remove ${email}`}
              className="rounded-full p-0.5 hover:bg-muted-foreground/20"
              onClick={(e) => { e.stopPropagation(); remove(email); }}
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        ))}
        <input
          id={id}
          ref={inputRef}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onFocus={() => setFocused(true)}
          onKeyDown={onKeyDown}
          onBlur={() => term.trim() && add(term)}
          placeholder={values.length ? "" : placeholder}
          className="min-w-[8rem] flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
          autoComplete="off"
        />

        {focused && (suggestions.length > 0 || contacts.isFetching) ? (
          <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-auto rounded-md border bg-popover p-1 shadow-md">
            {contacts.isFetching && suggestions.length === 0 ? (
              <div className="flex items-center gap-2 px-2 py-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching contacts…
              </div>
            ) : null}
            {suggestions.map((c) => (
              <button
                key={c.email}
                type="button"
                onMouseDown={(e) => { e.preventDefault(); add(c.email); }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent"
              >
                <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.name ?? c.email}</span>
                  <span className="block truncate text-xs text-muted-foreground">{c.email}</span>
                </span>
                <span className={cn(
                  "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                  c.type === "staff" ? "bg-violet-100 text-violet-700" : "bg-emerald-100 text-emerald-700",
                )}>
                  {c.type}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
