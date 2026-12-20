import type { KeyboardEvent } from "react";

/**
 * Keyboard twin of onClick for a focusable non-button element (row, card, cell):
 * Enter or Space on the element itself runs `activate`. Keys pressed inside a
 * child control (input, link, button) are left alone.
 */
export function onActivateKeys(activate: () => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activate();
    }
  };
}
