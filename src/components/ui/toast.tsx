"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import type { ToastType } from "@/lib/types";

interface ToastProps {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  onDismiss: (id: string) => void;
}

const toastStyles: Record<ToastType, string> = {
  success: "text-green-900 [&_svg]:text-green-600",
  error: "text-red-900 [&_svg]:text-red-600",
  warning: "text-amber-900 [&_svg]:text-amber-600",
  info: "text-ink [&_svg]:text-violet",
};

const toastIcons: Record<ToastType, string> = {
  success: "✓",
  error: "✕",
  warning: "⚠",
  info: "ℹ",
};

export function ToastNotification({ id, type, title, message, onDismiss }: ToastProps) {
  React.useEffect(() => {
    const timer = setTimeout(() => onDismiss(id), 5000);
    return () => clearTimeout(timer);
  }, [id, onDismiss]);

  return (
    <div
      className={cn(
        "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-card glass-thick p-4",
        toastStyles[type]
      )}
      role="alert"
    >
      <span className="text-lg font-bold">{toastIcons[type]}</span>
      <div className="flex-1">
        <p className="text-sm font-semibold">{title}</p>
        {message && <p className="mt-1 text-xs opacity-80">{message}</p>}
      </div>
      <button
        onClick={() => onDismiss(id)}
        className="rounded-md p-1 opacity-70 hover:opacity-100"
        aria-label="Dismiss"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function ToastContainer({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2">
      {children}
    </div>
  );
}
