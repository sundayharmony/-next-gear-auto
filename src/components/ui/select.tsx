"use client";

import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { inputBase } from "./input";

/**
 * Site-wide dropdown. Same API as a native <select> (value / defaultValue / onChange(e) with
 * e.target.value, <option> and <optgroup> children, name, required, ref), but the open list is
 * a themed popover instead of the browser's plain white list with the blue highlight.
 *
 * A visually hidden native <select> still holds the value: it carries name/required/form
 * submission and the forwarded ref, and fires the caller's onChange as a real change event.
 */
export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  error?: string;
  label?: string;
  hint?: string;
  icon?: React.ReactNode;
  /** Width/flex classes for the outer wrapper (the chevron is positioned against it). */
  wrapperClassName?: string;
  /** Extra classes for the open list. */
  contentClassName?: string;
}

/** Radix forbids "" as an item value; native selects use it for "All" / placeholder options. */
const EMPTY = "__nga_empty__";
const toRadix = (v: string) => (v === "" ? EMPTY : v);
const fromRadix = (v: string) => (v === EMPTY ? "" : v);

type ParsedOption = { kind: "option"; value: string; label: React.ReactNode; text: string; disabled: boolean };
type ParsedGroup = { kind: "group"; label: React.ReactNode; options: ParsedOption[] };

function nodeText(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return nodeText(node.props.children);
  return "";
}

type OptionProps = { value?: string | number | readonly string[]; children?: React.ReactNode; disabled?: boolean; hidden?: boolean };
type GroupProps = { label?: React.ReactNode; children?: React.ReactNode; disabled?: boolean };

function parseOptions(children: React.ReactNode, groupDisabled = false): Array<ParsedOption | ParsedGroup> {
  const out: Array<ParsedOption | ParsedGroup> = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment) {
      out.push(...parseOptions((child.props as { children?: React.ReactNode }).children, groupDisabled));
      return;
    }
    if (child.type === "optgroup") {
      const props = child.props as GroupProps;
      const options = parseOptions(props.children, groupDisabled || !!props.disabled).filter(
        (o): o is ParsedOption => o.kind === "option",
      );
      out.push({ kind: "group", label: props.label, options });
      return;
    }
    if (child.type === "option") {
      const props = child.props as OptionProps;
      if (props.hidden) return;
      const text = nodeText(props.children);
      out.push({
        kind: "option",
        value: props.value === undefined ? text : String(props.value),
        label: props.children,
        text,
        disabled: groupDisabled || !!props.disabled,
      });
    }
  });
  return out;
}

function flatOptions(items: Array<ParsedOption | ParsedGroup>): ParsedOption[] {
  return items.flatMap((i) => (i.kind === "group" ? i.options : [i]));
}

const ITEM_CLASS =
  "nga-select-item relative flex w-full cursor-pointer select-none items-center rounded-lg py-2 pl-3 pr-9 text-sm text-gray-700 outline-none transition-colors data-[highlighted]:bg-purple-50 data-[highlighted]:text-purple-700 data-[state=checked]:font-semibold data-[state=checked]:text-purple-700 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40";

function renderItem(o: ParsedOption) {
  return (
    <SelectPrimitive.Item key={o.value} value={toRadix(o.value)} disabled={o.disabled} textValue={o.text} className={ITEM_CLASS}>
      <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-3 inline-flex items-center">
        <Check className="h-4 w-4" aria-hidden="true" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

function setNativeValue(select: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  if (setter) setter.call(select, value);
  else select.value = value;
  // React listens for the native change event on <select>, so the caller's onChange runs as usual.
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      className,
      error,
      label,
      hint,
      icon,
      id,
      children,
      wrapperClassName,
      contentClassName,
      value,
      defaultValue,
      onChange,
      disabled,
      title,
      "aria-label": ariaLabel,
      "aria-labelledby": ariaLabelledBy,
      "aria-describedby": ariaDescribedBy,
      onBlur,
      onFocus,
      ...nativeProps
    },
    ref,
  ) => {
    const nativeRef = React.useRef<HTMLSelectElement | null>(null);
    const setRefs = React.useCallback(
      (node: HTMLSelectElement | null) => {
        nativeRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      },
      [ref],
    );

    const items = React.useMemo(() => parseOptions(children), [children]);
    const options = React.useMemo(() => flatOptions(items), [items]);

    const isControlled = value !== undefined;
    const [innerValue, setInnerValue] = React.useState<string>(() =>
      defaultValue !== undefined ? String(defaultValue) : (options[0]?.value ?? ""),
    );
    const current = isControlled ? String(value) : innerValue;
    const selected = options.find((o) => o.value === current);

    const handleValueChange = (next: string) => {
      const v = fromRadix(next);
      if (!isControlled) setInnerValue(v);
      if (nativeRef.current) setNativeValue(nativeRef.current, v);
    };

    const describedBy = ariaDescribedBy ?? (error ? `${id}-error` : hint ? `${id}-hint` : undefined);

    return (
      <div className={cn("w-full", wrapperClassName)}>
        {label && (
          <label htmlFor={id} className="nga-label mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500">
            {label}
          </label>
        )}
        <div className="relative">
          <SelectPrimitive.Root value={toRadix(current)} onValueChange={handleValueChange} disabled={disabled}>
            <SelectPrimitive.Trigger
              id={id}
              title={title}
              aria-label={ariaLabel}
              aria-labelledby={ariaLabelledBy}
              aria-describedby={describedBy}
              aria-invalid={error ? "true" : undefined}
              onBlur={onBlur as unknown as React.FocusEventHandler<HTMLButtonElement>}
              onFocus={onFocus as unknown as React.FocusEventHandler<HTMLButtonElement>}
              className={cn(
                inputBase,
                "nga-select-trigger items-center justify-between gap-2 text-left cursor-pointer pr-10 data-[state=open]:border-purple-500 data-[state=open]:bg-white data-[state=open]:ring-[3px] data-[state=open]:ring-purple-500/20",
                icon && "pl-10",
                error
                  ? "border-red-400 focus:ring-red-500/20 focus:border-red-500 bg-red-50/50"
                  : "border-gray-200 hover:border-purple-300 hover:bg-white",
                className,
              )}
            >
              {icon && (
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">{icon}</span>
              )}
              <span className={cn("block min-w-0 flex-1 truncate", selected && !selected.disabled ? "" : "text-gray-400")}>
                <SelectPrimitive.Value>{selected ? selected.label : current}</SelectPrimitive.Value>
              </span>
              <SelectPrimitive.Icon asChild>
                <ChevronDown
                  className="nga-select-chevron pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 transition-transform duration-200 [[data-state=open]>&]:rotate-180"
                  aria-hidden="true"
                />
              </SelectPrimitive.Icon>
            </SelectPrimitive.Trigger>
            <SelectPrimitive.Portal>
              <SelectPrimitive.Content
                position="popper"
                sideOffset={6}
                collisionPadding={12}
                className={cn(
                  "nga-select-content relative z-[1000] max-h-[min(20rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl shadow-purple-900/10",
                  "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
                  contentClassName,
                )}
              >
                <SelectPrimitive.ScrollUpButton className="flex h-6 items-center justify-center text-gray-400">
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                </SelectPrimitive.ScrollUpButton>
                <SelectPrimitive.Viewport className="p-1.5">
                  {items.map((item, i) =>
                    item.kind === "group" ? (
                      <SelectPrimitive.Group key={`g-${i}`}>
                        <SelectPrimitive.Label className="nga-select-group px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                          {item.label}
                        </SelectPrimitive.Label>
                        {item.options.map(renderItem)}
                      </SelectPrimitive.Group>
                    ) : (
                      renderItem(item)
                    ),
                  )}
                </SelectPrimitive.Viewport>
                <SelectPrimitive.ScrollDownButton className="flex h-6 items-center justify-center text-gray-400">
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </SelectPrimitive.ScrollDownButton>
              </SelectPrimitive.Content>
            </SelectPrimitive.Portal>
          </SelectPrimitive.Root>

          {/* Holds the value for forms, refs and onChange. Hidden from sight and from assistive tech. */}
          <select
            ref={setRefs}
            aria-hidden="true"
            tabIndex={-1}
            className="nga-select-native pointer-events-none absolute inset-0 h-full w-full opacity-0"
            value={isControlled ? current : undefined}
            defaultValue={isControlled ? undefined : defaultValue}
            onChange={onChange}
            disabled={disabled}
            {...nativeProps}
          >
            {children}
          </select>
        </div>
        {error && <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-red-500">{error}</p>}
        {!error && hint && <p id={`${id}-hint`} className="mt-1.5 text-xs text-gray-400">{hint}</p>}
      </div>
    );
  },
);
Select.displayName = "Select";

export { Select };
