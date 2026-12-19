import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils/cn";

/**
 * The one container for the glass look. Pick a material, not colours:
 * - surface: cards and panels in the page flow (default)
 * - glass:   floating chrome over moving content (real backdrop blur)
 * - thick:   sheets, popovers, anything text-heavy that floats
 * - inset:   wells inside another panel (stat tiles, list rows)
 * - tint:    violet glass for heroes and call-to-action bands (white text)
 */
const glassPanelVariants = cva("relative", {
  variants: {
    material: {
      surface: "surface",
      glass: "glass",
      thick: "glass-thick",
      inset: "surface-inset",
      tint: "glass-tint",
    },
    radius: {
      control: "rounded-control",
      card: "rounded-card",
      sheet: "rounded-sheet",
    },
    padding: {
      none: "",
      sm: "p-4",
      md: "p-5 sm:p-6",
      lg: "p-6 sm:p-10",
    },
    interactive: {
      true: "surface-interactive",
      false: "",
    },
  },
  defaultVariants: { material: "surface", radius: "card", padding: "md", interactive: false },
});

export interface GlassPanelProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof glassPanelVariants> {
  as?: "div" | "section" | "article" | "aside";
}

const GlassPanel = React.forwardRef<HTMLDivElement, GlassPanelProps>(
  ({ as: Tag = "div", className, material, radius, padding, interactive, ...props }, ref) => (
    <Tag
      ref={ref as React.Ref<HTMLDivElement>}
      className={cn(glassPanelVariants({ material, radius, padding, interactive }), className)}
      {...props}
    />
  )
);
GlassPanel.displayName = "GlassPanel";

export { GlassPanel, glassPanelVariants };
