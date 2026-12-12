"use client";

import * as React from "react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AlertTriangle, HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

export interface ConfirmOptions {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Destructive actions get a red confirm button and warning icon. */
  tone?: "danger" | "default";
}

type ConfirmFn = (options: ConfirmOptions | string) => Promise<boolean>;

const ConfirmContext = React.createContext<ConfirmFn | null>(null);

/**
 * Styled, accessible replacement for window.confirm in staff panels.
 * Mounted once in StaffPanelShell; use via `const confirmAction = useConfirm()`.
 */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { open: boolean }) | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const settle = useCallback((value: boolean) => {
    resolverRef.current?.(value);
    resolverRef.current = null;
    setState((prev) => (prev ? { ...prev, open: false } : prev));
  }, []);

  const confirm = useCallback<ConfirmFn>((options) => {
    const opts: ConfirmOptions = typeof options === "string" ? { title: options } : options;
    // A second request while one is open resolves the first as cancelled.
    resolverRef.current?.(false);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setState({ ...opts, open: true });
    });
  }, []);

  useEffect(() => () => resolverRef.current?.(false), []);

  const danger = state?.tone === "danger";
  const Icon = danger ? AlertTriangle : HelpCircle;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <DialogPrimitive.Root open={Boolean(state?.open)} onOpenChange={(open) => !open && settle(false)}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[110] bg-black/50 backdrop-blur-sm" />
          <DialogPrimitive.Content
            role="alertdialog"
            className={cn(
              "fixed z-[110] w-[calc(100%-2rem)] max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-xl outline-none",
              "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 sm:p-6"
            )}
            onOpenAutoFocus={(e) => {
              // Focus the safe choice first for destructive prompts.
              if (danger) {
                e.preventDefault();
                (e.currentTarget as HTMLElement).querySelector<HTMLButtonElement>("[data-confirm-cancel]")?.focus();
              }
            }}
          >
            <div className="flex gap-3.5">
              <span
                className={cn(
                  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
                  danger ? "bg-red-50 text-red-600" : "bg-purple-50 text-purple-600"
                )}
              >
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <DialogPrimitive.Title className="text-base font-semibold text-gray-900">
                  {state?.title}
                </DialogPrimitive.Title>
                {state?.description ? (
                  <DialogPrimitive.Description className="mt-1.5 text-sm text-gray-600">
                    {state.description}
                  </DialogPrimitive.Description>
                ) : (
                  <DialogPrimitive.Description className="sr-only">Confirm this action</DialogPrimitive.Description>
                )}
              </div>
            </div>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" data-confirm-cancel onClick={() => settle(false)}>
                {state?.cancelLabel ?? "Cancel"}
              </Button>
              <Button
                type="button"
                onClick={() => settle(true)}
                className={danger ? "bg-red-600 text-white hover:bg-red-700" : undefined}
              >
                {state?.confirmLabel ?? (danger ? "Delete" : "Confirm")}
              </Button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </ConfirmContext.Provider>
  );
}

/** Returns an async confirm(). Falls back to window.confirm outside a ConfirmProvider. */
export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  return useCallback<ConfirmFn>(
    async (options) => {
      if (ctx) return ctx(options);
      if (typeof window === "undefined") return false;
      const opts = typeof options === "string" ? { title: options } : options;
      const extra = typeof opts.description === "string" ? `\n\n${opts.description}` : "";
      return window.confirm(`${opts.title}${extra}`);
    },
    [ctx]
  );
}
