"use client";

import { CustomerFormDialog } from "@/components/admin/customer-form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiGet } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Customer } from "@/lib/types";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Building2, Loader2, Search, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * Type-ahead customer picker. The admin types a name / email / phone / NZBN and
 * matching customers are suggested underneath; if nobody matches they can add
 * the typed name as a new customer without leaving the form.
 */
export function CustomerPicker({
  value,
  onChange,
  enabled = true,
  placeholder = "Start typing a customer name…",
}: {
  value: Customer | null;
  onChange: (customer: Customer | null) => void;
  /** Pause fetching while the parent dialog is closed. */
  enabled?: boolean;
  placeholder?: string;
}) {
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 200);
    return () => clearTimeout(t);
  }, [term]);

  useEffect(() => {
    if (!enabled) setTerm("");
  }, [enabled]);

  // Close the suggestion list on outside click.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setFocused(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const results = useQuery({
    queryKey: ["admin", "customers", "picker", debounced],
    queryFn: () => apiGet<Customer[]>("admin/customers", { params: { search: debounced || undefined, per_page: 8, sort: "name" } }),
    enabled: enabled && !value,
    placeholderData: keepPreviousData,
  });
  const options = results.data ?? [];
  const showCreate = term.trim().length > 0;
  const total = options.length + (showCreate ? 1 : 0);

  useEffect(() => setActive(0), [debounced]);

  const pick = (c: Customer) => {
    onChange(c);
    setTerm("");
    setFocused(false);
  };

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-xl border bg-primary/5 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate text-sm font-medium">
            {value.entity_type === "company" ? <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : null}
            {value.name}
          </p>
          <p className="truncate text-xs text-muted-foreground">{value.email}{value.phone ? ` · ${value.phone}` : ""}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!total) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setFocused(true); setActive((i) => (i + 1) % total); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => (i - 1 + total) % total); }
    if (e.key === "Enter") {
      e.preventDefault();
      if (active < options.length) pick(options[active]);
      else if (showCreate) setCreating(true);
    }
    if (e.key === "Escape") setFocused(false);
  };

  return (
    <div ref={wrapRef} className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={term}
        onChange={(e) => { setTerm(e.target.value); setFocused(true); }}
        onFocus={() => setFocused(true)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className="pl-9 pr-9"
        autoComplete="off"
        role="combobox"
        aria-expanded={focused}
      />
      {results.isFetching ? <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : null}

      {focused ? (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg" role="listbox">
          {options.length === 0 && !results.isFetching ? (
            <p className="px-2.5 py-2 text-sm text-muted-foreground">
              {debounced ? `No customers match "${debounced}".` : "No customers yet."}
            </p>
          ) : null}
          {options.map((c, i) => (
            <button
              key={c.id}
              type="button"
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(c)}
              className={cn("flex w-full flex-col items-start rounded-lg px-2.5 py-2 text-left transition-colors", i === active ? "bg-muted" : "hover:bg-muted/60")}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {c.entity_type === "company" ? <Building2 className="h-3.5 w-3.5 text-muted-foreground" /> : null}
                {c.name}
              </span>
              <span className="text-xs text-muted-foreground">{c.email}{c.phone ? ` · ${c.phone}` : ""}</span>
            </button>
          ))}
          {showCreate ? (
            <button
              type="button"
              onMouseEnter={() => setActive(options.length)}
              onClick={() => setCreating(true)}
              className={cn(
                "mt-1 flex w-full items-center gap-2 rounded-lg border-t px-2.5 py-2 text-left text-sm font-medium text-primary transition-colors",
                active === options.length ? "bg-primary/10" : "hover:bg-primary/5",
              )}
            >
              <UserPlus className="h-4 w-4" /> Add &ldquo;{term.trim()}&rdquo; as a new customer
            </button>
          ) : null}
        </div>
      ) : null}

      <CustomerFormDialog
        open={creating}
        onOpenChange={setCreating}
        customer={null}
        initialName={term.trim()}
        onSaved={(c) => pick(c)}
      />
    </div>
  );
}
