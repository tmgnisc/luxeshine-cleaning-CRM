"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NZ_CITIES } from "@/lib/nz-cities";
import { cn } from "@/lib/utils";
import { Check, ChevronsUpDown } from "lucide-react";
import { useState } from "react";

interface CitySelectProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
}

/**
 * A searchable combobox of New Zealand cities/towns. You can type to filter the
 * list and pick a suggestion, or type any value and commit it (Enter or the
 * "Use …" option) — so places not in the canonical list are still accepted.
 */
export function CitySelect({ value, onChange, id, placeholder = "Select or type a city", disabled }: CitySelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const q = query.trim();
  const filtered = NZ_CITIES.filter((c) => c.toLowerCase().includes(q.toLowerCase()));
  const canAdd = q.length > 0 && !NZ_CITIES.some((c) => c.toLowerCase() === q.toLowerCase());

  const commit = (v: string) => {
    onChange(v);
    setQuery("");
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery(""); }}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          id={id}
          disabled={disabled}
          role="combobox"
          aria-expanded={open}
          className={cn("w-full justify-between font-normal", !value && "text-muted-foreground")}
        >
          <span className="truncate">{value || placeholder}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <div className="border-b p-2">
          <Input
            autoFocus
            value={query}
            placeholder="Search or type a city…"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && q) { e.preventDefault(); commit(q); } }}
          />
        </div>
        <div className="max-h-60 overflow-y-auto p-1">
          {canAdd ? (
            <button
              type="button"
              onClick={() => commit(q)}
              className="flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              Use “{q}”
            </button>
          ) : null}
          {filtered.length === 0 && !canAdd ? (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">No cities found.</p>
          ) : (
            filtered.map((city) => (
              <button
                key={city}
                type="button"
                onClick={() => commit(city)}
                className="flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
              >
                <span className="truncate">{city}</span>
                {value === city ? <Check className="h-4 w-4 shrink-0" /> : null}
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
