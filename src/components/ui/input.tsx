import * as React from "react";
import { cn } from "@/lib/utils/cn";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: string;
  label?: string;
  hint?: string;
  icon?: React.ReactNode;
}

const inputBase =
  "nga-input flex h-11 w-full rounded-control border bg-white/70 px-3.5 py-2.5 text-sm text-ink shadow-[inset_0_1px_2px_rgba(28,21,48,0.04)] transition-all duration-200 placeholder:text-ink-dim/70 focus:outline-none focus:ring-[3px] focus:ring-violet/20 focus:border-violet focus:bg-white disabled:cursor-not-allowed disabled:bg-white/40 disabled:text-ink-dim";

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, error, label, hint, icon, id, ...props }, ref) => {
    // Fallback id so `label` and `hint`/`error` stay linked when callers pass no id.
    const autoId = React.useId();
    const fieldId = id ?? autoId;
    return (
      <div className="w-full">
        {label && (
          <label htmlFor={fieldId} className="nga-label mb-1.5 block text-[13px] font-medium text-ink-muted">
            {label}
          </label>
        )}
        <div className="relative">
          {icon && (
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-dim">
              {icon}
            </span>
          )}
          <input
            type={type}
            id={fieldId}
            className={cn(
              inputBase,
              icon && "pl-10",
              error ? "border-red-400 focus:ring-red-500/20 focus:border-red-500 bg-red-50/50" : "border-hairline hover:border-violet/40 hover:bg-white/90",
              "file:border-0 file:bg-transparent file:text-sm file:font-medium",
              className
            )}
            ref={ref}
            aria-invalid={error ? "true" : undefined}
            aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
            {...props}
          />
        </div>
        {error && <p id={`${fieldId}-error`} className="mt-1.5 text-xs font-medium text-red-600">{error}</p>}
        {!error && hint && <p id={`${fieldId}-hint`} className="mt-1.5 text-xs text-ink-dim">{hint}</p>}
      </div>
    );
  }
);
Input.displayName = "Input";

export { Input, inputBase };
