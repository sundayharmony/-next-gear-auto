import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils/cn";

/** A small rounded glass well that holds one line icon in brand violet. */
export function IconWell({
  icon: Icon,
  className,
  size = "md",
}: {
  icon: LucideIcon;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[14px] bg-violet-wash text-violet-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]",
        size === "md" ? "h-11 w-11" : "h-8 w-8 rounded-[10px]",
        className
      )}
    >
      <Icon className={size === "md" ? "h-5 w-5" : "h-4 w-4"} strokeWidth={1.75} />
    </span>
  );
}
