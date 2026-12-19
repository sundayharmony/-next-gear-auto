"use client";

import * as React from "react";
import { Select, type SelectProps } from "./select";

/** "HH:MM" (24h) → "9:30 AM". */
function label12(value: string): string {
  const [h, m] = value.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return value;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

const HALF_HOURS = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  return `${String(h).padStart(2, "0")}:${i % 2 ? "30" : "00"}`;
});

export interface TimeSelectProps extends Omit<SelectProps, "value" | "onChange" | "children"> {
  /** "HH:MM" (24h), same as a native time input. "" means no time. */
  value: string;
  onChange: (value: string) => void;
  /** Adds a first option for "" (e.g. "Keep current time"). */
  emptyLabel?: string;
}

/** Themed replacement for <input type="time">: half-hour steps, keeps any odd current value. */
export function TimeSelect({ value, onChange, emptyLabel, ...props }: TimeSelectProps) {
  const current = (value || "").slice(0, 5);
  const options = React.useMemo(() => {
    if (!current || HALF_HOURS.includes(current)) return HALF_HOURS;
    return [...HALF_HOURS, current].sort();
  }, [current]);

  return (
    <Select {...props} value={current} onChange={(e) => onChange(e.target.value)}>
      {emptyLabel !== undefined ? <option value="">{emptyLabel}</option> : current ? null : <option value="">Select time</option>}
      {options.map((t) => (
        <option key={t} value={t}>
          {label12(t)}
        </option>
      ))}
    </Select>
  );
}
