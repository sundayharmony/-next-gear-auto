import * as React from "react";
import { cn } from "@/lib/utils/cn";

/** A page section: consistent vertical rhythm and the 80rem content width. */
export function Section({
  className,
  children,
  narrow = false,
  ...props
}: React.HTMLAttributes<HTMLElement> & { narrow?: boolean }) {
  return (
    <section className={cn("px-4 py-14 sm:px-6 sm:py-20 lg:px-8", className)} {...props}>
      <div className={cn("mx-auto", narrow ? "max-w-4xl" : "max-w-7xl")}>{children}</div>
    </section>
  );
}

interface SectionHeadingProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Right-aligned link or button beside the title (desktop) / under it (phone). */
  action?: React.ReactNode;
  align?: "left" | "center";
  className?: string;
  as?: "h1" | "h2" | "h3";
}

/** Section title + one line of context. Left aligned by default, like the rest of the site. */
export function SectionHeading({
  title,
  description,
  action,
  align = "left",
  className,
  as: Tag = "h2",
}: SectionHeadingProps) {
  return (
    <div
      className={cn(
        "mb-8 flex flex-col gap-4 sm:mb-10",
        align === "center" ? "items-center text-center" : "sm:flex-row sm:items-end sm:justify-between",
        className
      )}
    >
      <div className={cn(align === "center" && "max-w-2xl")}>
        <Tag className="text-[1.75rem] font-semibold leading-[1.1] tracking-[-0.028em] text-ink sm:text-[2.5rem]">
          {title}
        </Tag>
        {description ? <p className="mt-3 max-w-xl text-base text-ink-muted sm:text-lg">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
