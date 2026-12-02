"use client";

import { NZ_CITIES } from "@/lib/nz-cities";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface CitySelectProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
}

/**
 * A dropdown of New Zealand cities/towns. Any existing value that isn't in the
 * canonical list (e.g. legacy data) is preserved as its own option so editing
 * never silently drops it.
 */
export function CitySelect({ value, onChange, id, placeholder = "Select a city", disabled }: CitySelectProps) {
  const options = value && !NZ_CITIES.includes(value) ? [value, ...NZ_CITIES] : NZ_CITIES;

  return (
    <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {options.map((city) => (
          <SelectItem key={city} value={city}>
            {city}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
