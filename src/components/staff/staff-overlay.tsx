"use client";

import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { STAFF_OVERLAY_Z } from "@/components/staff/staff-overlay-z";
import { StaffPortal } from "@/components/staff/staff-portal";
import { useLockBodyScroll } from "@/lib/hooks/use-lock-body-scroll";

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
}

/**
 * Dialog keyboard behaviour shared by the staff overlays: Escape closes, Tab stays inside,
 * focus moves into the dialog on open and back to the opener on close.
 *
 * - Runs once per open. Callers pass inline onClose arrows, so depending on onClose re-ran the
 *   effect on every parent render and yanked focus back to the panel mid-typing.
 * - Ignores keys while focus is in another layer (a modal stacked on a side panel, a Radix
 *   popover): previously one Escape closed both the modal and the panel under it.
 * - StaffPortal mounts one tick late, so the first focus retries on the next frames.
 */
function useStaffDialogKeys(ref: React.RefObject<HTMLDivElement | null>, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusInsideOrNowhere = () => {
      const active = document.activeElement;
      return !active || active === document.body || !!ref.current?.contains(active);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !ref.current || !focusInsideOrNowhere()) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = getFocusable(ref.current);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    let frame = 0;
    let tries = 0;
    const focusPanel = () => {
      if (ref.current) {
        if (!ref.current.contains(document.activeElement)) ref.current.focus();
      } else if (tries++ < 5) {
        frame = requestAnimationFrame(focusPanel);
      }
    };
    focusPanel();

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      cancelAnimationFrame(frame);
      if (opener?.isConnected) opener.focus();
    };
  }, [ref]);
}

export interface StaffSidePanelProps {
  onClose: () => void;
  ariaLabel: string;
  children: React.ReactNode;
  panelClassName?: string;
  maxWidthClassName?: string;
}

/** Right-side staff drawer above bottom tab bar (z-[100]). Full-screen sheet on phones. */
export function StaffSidePanel({
  onClose,
  ariaLabel,
  children,
  panelClassName,
  maxWidthClassName = "lg:max-w-lg",
}: StaffSidePanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useLockBodyScroll(true);
  useStaffDialogKeys(panelRef, onClose);

  return (
    <StaffPortal>
      <div className={cn("fixed inset-0 flex overflow-hidden", STAFF_OVERLAY_Z)} role="presentation">
        <button
          type="button"
          className="hidden lg:block flex-1 cursor-default border-0 bg-black/50 p-0"
          onClick={onClose}
          aria-label="Close panel"
          tabIndex={-1}
        />
        <div
          ref={panelRef}
          className={cn(
            "flex h-[100dvh] w-full min-w-0 flex-col overflow-hidden bg-white shadow-xl outline-none lg:h-full",
            maxWidthClassName,
            panelClassName
          )}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          tabIndex={-1}
        >
          <div className="nga-overlay-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {children}
          </div>
        </div>
      </div>
    </StaffPortal>
  );
}

export interface StaffPanelHeaderProps {
  title: React.ReactNode;
  onClose: () => void;
  leading?: React.ReactNode;
}

/** Fixed panel header with safe-area padding for full-screen mobile drawers. */
export function StaffPanelHeader({ title, onClose, leading }: StaffPanelHeaderProps) {
  return (
    <div
      className="sticky top-0 z-10 shrink-0 border-b border-hairline glass-bar px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top,0px))] lg:pt-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {leading}
          <h2 className="truncate text-lg font-semibold text-ink">{title}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="nga-overlay-close -mr-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-fill"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

export interface StaffCenterModalProps {
  onClose: () => void;
  ariaLabel: string;
  children: React.ReactNode;
  className?: string;
  /** Nested modals (e.g. invoice over booking detail) need a higher stack. */
  elevated?: boolean;
  onBackdropClick?: () => void;
}

/** Centered staff modal above bottom tab bar (z-[100]). Bottom sheet on phones. */
export interface StaffInlineOverlayProps {
  open: boolean;
  onClose?: () => void;
  children: React.ReactNode;
  className?: string;
  backdropClassName?: string;
  elevated?: boolean;
  ariaLabel?: string;
}

/** Lightweight confirm/lightbox layer above the staff tab bar. */
export function StaffInlineOverlay({
  open,
  onClose,
  children,
  className,
  backdropClassName = "bg-black/50",
  elevated = false,
  ariaLabel,
}: StaffInlineOverlayProps) {
  useLockBodyScroll(open);
  if (!open) return null;

  return (
    <StaffPortal>
      <div
        className={cn(
          "fixed inset-0 flex items-center justify-center p-4",
          elevated ? "z-[120]" : STAFF_OVERLAY_Z,
          backdropClassName
        )}
        role="presentation"
        onClick={onClose}
      >
        <div
          className={cn("outline-none", className)}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          onClick={(e) => e.stopPropagation()}
        >
          {children}
        </div>
      </div>
    </StaffPortal>
  );
}

export function StaffCenterModal({
  onClose,
  ariaLabel,
  children,
  className,
  elevated = false,
  onBackdropClick,
}: StaffCenterModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropClose = onBackdropClick ?? onClose;
  useLockBodyScroll(true);
  useStaffDialogKeys(dialogRef, onClose);

  return (
    <StaffPortal>
      <div
        className={cn(
          "fixed inset-0 flex items-end justify-center bg-black/50 lg:items-center lg:p-4",
          elevated ? "z-[120]" : STAFF_OVERLAY_Z
        )}
        onClick={backdropClose}
        role="presentation"
      >
        <div
          ref={dialogRef}
          className={cn(
            "flex w-full max-h-[min(92dvh,100%)] min-h-0 flex-col overflow-hidden bg-white shadow-xl outline-none",
            "rounded-t-2xl pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:max-w-lg lg:rounded-xl lg:pb-0",
            className
          )}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
        >
          {children}
        </div>
      </div>
    </StaffPortal>
  );
}
