"use client";

import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { inputBase } from "./input";

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */

const MONTHS = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];
const DAYS = ["Su","Mo","Tu","We","Th","Fr","Sa"];

/** Parse "YYYY-MM-DD" → Date in local timezone (avoids UTC offset issues) */
function parseLocal(iso: string): Date | null {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

/** Date → "YYYY-MM-DD" */
function toISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Format for display: "Apr 5, 2026" */
function formatDisplay(iso: string): string {
  const date = parseLocal(iso);
  if (!date) return "";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function getFirstDayOfWeek(year: number, month: number): number {
  return new Date(year, month, 1).getDay();
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isToday(date: Date): boolean {
  return isSameDay(date, new Date());
}

/* ------------------------------------------------------------------ */
/*  Props                                                             */
/* ------------------------------------------------------------------ */

export interface DatePickerProps {
  /** Value in "YYYY-MM-DD" format (same as native date input) */
  value?: string;
  /** Callback with "YYYY-MM-DD" string */
  onChange?: (value: string) => void;
  /** Min date in "YYYY-MM-DD" */
  min?: string;
  /** Max date in "YYYY-MM-DD" */
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  label?: string;
  error?: string;
  id?: string;
}

/* ------------------------------------------------------------------ */
/*  Component                                                         */
/* ------------------------------------------------------------------ */

export function DatePicker({
  value = "",
  onChange,
  min,
  max,
  placeholder = "Select date",
  disabled = false,
  className,
  label,
  error,
  id,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const autoId = React.useId();
  const fieldId = id ?? autoId;
  const errorId = `${fieldId}-error`;

  // Calendar view state — default to selected date's month, or today
  const selected = parseLocal(value);
  const [viewYear, setViewYear] = React.useState(
    () => selected?.getFullYear() ?? new Date().getFullYear()
  );
  const [viewMonth, setViewMonth] = React.useState(
    () => selected?.getMonth() ?? new Date().getMonth()
  );

  // Sync view to selected date when value changes externally
  React.useEffect(() => {
    if (selected) {
      setViewYear(selected.getFullYear());
      setViewMonth(selected.getMonth());
    }
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const minDate = parseLocal(min ?? "");
  const maxDate = parseLocal(max ?? "");

  function isDisabled(date: Date): boolean {
    if (minDate && date < minDate) return true;
    if (maxDate && date > maxDate) return true;
    return false;
  }

  function prevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function selectDate(date: Date) {
    onChange?.(toISO(date));
    setOpen(false);
  }

  // Build calendar grid
  const daysInMonth = getDaysInMonth(viewYear, viewMonth);
  const firstDay = getFirstDayOfWeek(viewYear, viewMonth);
  const totalSlots = Math.ceil((firstDay + daysInMonth) / 7) * 7;

  const cells: (Date | null)[] = [];
  for (let i = 0; i < totalSlots; i++) {
    const dayNum = i - firstDay + 1;
    if (dayNum < 1 || dayNum > daysInMonth) {
      cells.push(null);
    } else {
      cells.push(new Date(viewYear, viewMonth, dayNum));
    }
  }

  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={fieldId}
          className="nga-label mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-dim"
        >
          {label}
        </label>
      )}

      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild disabled={disabled}>
          <button
            type="button"
            id={fieldId}
            className={cn(
              inputBase,
              "text-left justify-between items-center gap-2",
              !value && "text-ink-dim",
              error
                ? "border-red-400 focus:ring-red-500/20 focus:border-red-500 bg-red-50/50"
                : "border-hairline hover:border-violet/40 hover:bg-white/90",
              disabled && "cursor-not-allowed bg-fill text-ink-dim",
              className
            )}
            aria-describedby={error ? errorId : undefined}
          >
            <span className="truncate">
              {value ? formatDisplay(value) : placeholder}
            </span>
            <Calendar className="h-4 w-4 shrink-0 text-ink-dim" />
          </button>
        </Popover.Trigger>

        <Popover.Portal>
          <Popover.Content
            className="z-[9999] w-[min(20rem,calc(100vw-2rem))] rounded-card glass-thick p-3 animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95"
            sideOffset={4}
            align="start"
            collisionPadding={16}
          >
            {/* Month/Year header */}
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                onClick={prevMonth}
                aria-label="Previous month"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-dim transition-colors hover:bg-fill hover:text-ink sm:h-8 sm:w-8"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-sm font-semibold text-ink">
                {MONTHS[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={nextMonth}
                aria-label="Next month"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-dim transition-colors hover:bg-fill hover:text-ink sm:h-8 sm:w-8"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Day-of-week headers */}
            <div className="mb-1 grid grid-cols-7 text-center">
              {DAYS.map((d) => (
                <span
                  key={d}
                  className="text-[10px] font-medium uppercase text-ink-dim"
                >
                  {d}
                </span>
              ))}
            </div>

            {/* Date grid */}
            <div className="grid grid-cols-7 gap-0.5">
              {cells.map((date, i) => {
                if (!date) {
                  return <span key={`empty-${i}`} />;
                }

                const sel = selected && isSameDay(date, selected);
                const today = isToday(date);
                const off = isDisabled(date);

                return (
                  <button
                    key={toISO(date)}
                    type="button"
                    disabled={off}
                    onClick={() => selectDate(date)}
                    className={cn(
                      "flex h-10 w-full items-center justify-center rounded-lg text-sm transition-colors sm:h-8",
                      sel
                        ? "bg-violet font-semibold text-white"
                        : today
                          ? "font-semibold text-violet-600"
                          : "text-ink-muted",
                      !sel && !off && "hover:bg-violet-50 hover:text-violet-700",
                      off && "cursor-not-allowed text-gray-300"
                    )}
                  >
                    {date.getDate()}
                  </button>
                );
              })}
            </div>

            {/* Today shortcut */}
            <div className="mt-2 border-t border-hairline pt-2">
              <button
                type="button"
                onClick={() => selectDate(new Date())}
                disabled={isDisabled(new Date())}
                className="w-full rounded-lg py-1.5 text-xs font-medium text-violet-600 transition-colors hover:bg-violet-50 disabled:cursor-not-allowed disabled:text-gray-300"
              >
                Today
              </button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {error && (
        <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
