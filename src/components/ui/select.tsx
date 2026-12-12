import * as React from "react";
import { cn } from "@/lib/utils/cn";
import { inputBase } from "./input";

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  error?: string;
  label?: string;
  hint?: string;
  icon?: React.ReactNode;
  /** Width/flex classes for the outer wrapper (the chevron is positioned against it). */
  wrapperClassName?: string;
}

const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, error, label, hint, icon, id, children, wrapperClassName, ...props }, ref) => {
    return (
      <div className={cn("w-full", wrapperClassName)}>
        {label && (
          <label htmlFor={id} className="nga-label mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500">
            {label}
          </label>
        )}
        <div className="relative">
          {icon && (
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">
              {icon}
            </span>
          )}
          <select
            id={id}
            className={cn(
              inputBase,
              "appearance-none cursor-pointer pr-10",
              icon && "pl-10",
              error ? "border-red-400 focus:ring-red-500/20 focus:border-red-500 bg-red-50/50" : "border-gray-200 hover:border-purple-300 hover:bg-white",
              className
            )}
            ref={ref}
            aria-invalid={error ? "true" : undefined}
            aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
            {...props}
          >
            {children}
          </select>
          {/* Chevron */}
          <svg
            className="nga-select-chevron pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
        </div>
        {error && <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-red-500">{error}</p>}
        {!error && hint && <p id={`${id}-hint`} className="mt-1.5 text-xs text-gray-400">{hint}</p>}
      </div>
    );
  }
);
Select.displayName = "Select";

export { Select };
