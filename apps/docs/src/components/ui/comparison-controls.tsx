import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cn } from "cn";
import { CheckIcon, ChevronDownIcon } from "lucide-react";

export interface ComparisonControlProps<Id extends string> {
  /** The accessible name. Add visible text next to the control if it needs one. */
  label: string;
  options: readonly { readonly value: Id; readonly label: string }[];
  value: Id;
  onChange: (value: Id) => void;
  /** Classes for the outer element, such as its width. */
  className?: string;
}

const FIELD =
  "h-8 w-full min-w-0 cursor-pointer rounded-md border bg-background text-left text-[length:inherit] text-foreground outline-none transition-colors hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50";
const CHEVRON = "pointer-events-none size-3.5 shrink-0 text-muted-foreground";

/**
 * A compact select. Touch devices get the native one. Both are in the HTML and
 * CSS shows one, so the server's markup doesn't depend on the device. The other
 * is `display: none`, which also hides it from assistive technology.
 */
export function ComparisonSelect<Id extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: ComparisonControlProps<Id>) {
  const pick = (next: string | null) => {
    const option = options.find((candidate) => candidate.value === next);
    if (option && option.value !== value) onChange(option.value);
  };

  return (
    <div data-slot="comparison-select" className={cn("min-w-0 text-[13px]", className)}>
      <div className="relative hidden pointer-coarse:block">
        <select
          aria-label={label}
          value={value}
          onChange={(event) => pick(event.target.value)}
          // iOS zooms the page when a focused field's text is under 16px.
          className={cn(FIELD, "h-10 appearance-none truncate pr-7 pl-2.5 text-base")}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDownIcon aria-hidden className={cn(CHEVRON, "absolute top-1/2 right-2 -translate-y-1/2")} />
      </div>

      <SelectPrimitive.Root<string> modal={false} items={options} value={value} onValueChange={pick}>
        <SelectPrimitive.Trigger
          aria-label={label}
          className={cn(
            FIELD,
            "group/select flex items-center gap-2 pr-2 pl-2.5 data-popup-open:border-foreground/25 pointer-coarse:hidden",
          )}
        >
          <SelectPrimitive.Value className="min-w-0 flex-1 truncate" />
          <ChevronDownIcon
            aria-hidden
            className={cn(CHEVRON, "group-data-popup-open/select:rotate-180 motion-safe:transition-transform")}
          />
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
          <SelectPrimitive.Positioner
            align="start"
            sideOffset={4}
            alignItemWithTrigger={false}
            className="isolate z-50 outline-none"
          >
            <SelectPrimitive.Popup
              className={cn(
                "max-h-[min(20rem,var(--available-height))] max-w-(--available-width) min-w-(--anchor-width) origin-(--transform-origin) overflow-y-auto overscroll-contain rounded-lg bg-popover p-1 text-[13px] text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none",
                "duration-150 ease-out data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 motion-reduce:animate-none",
              )}
            >
              <SelectPrimitive.List>
                {options.map((option) => (
                  <SelectPrimitive.Item
                    key={option.value}
                    value={option.value}
                    className="flex min-h-7 cursor-default items-center gap-4 rounded-xs px-2 py-1 outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                  >
                    <SelectPrimitive.ItemText className="min-w-0 flex-1 truncate">
                      {option.label}
                    </SelectPrimitive.ItemText>
                    <span className="size-3.5 shrink-0">
                      <SelectPrimitive.ItemIndicator>
                        <CheckIcon aria-hidden className="size-3.5" />
                      </SelectPrimitive.ItemIndicator>
                    </span>
                  </SelectPrimitive.Item>
                ))}
              </SelectPrimitive.List>
            </SelectPrimitive.Popup>
          </SelectPrimitive.Positioner>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </div>
  );
}

/**
 * A flat row of tabs with a line under the current one. Arrow keys move between
 * tabs, Enter or Space picks one. The caller renders what the tabs switch, as
 * `<div role="tabpanel" aria-label={...}>`. A row too long for its space scrolls.
 */
export function ComparisonTabs<Id extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: ComparisonControlProps<Id>) {
  return (
    <TabsPrimitive.Root
      data-slot="comparison-tabs"
      value={value}
      onValueChange={(next: Id) => {
        if (next !== value) onChange(next);
      }}
      // Covers the divider under a flex row, so the current tab's line sits on it.
      className={cn("-mb-px min-w-0 self-end overflow-x-auto text-[13px] [scrollbar-width:none]", className)}
    >
      <TabsPrimitive.List aria-label={label} className="flex w-max min-w-full gap-4">
        {options.map((option) => (
          <TabsPrimitive.Tab
            key={option.value}
            value={option.value}
            className={cn(
              "relative h-10 shrink-0 cursor-pointer rounded-sm font-medium whitespace-nowrap text-muted-foreground outline-none transition-colors hover:text-foreground aria-selected:text-foreground",
              "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-foreground after:opacity-0 aria-selected:after:opacity-100",
              // Inset, because the scrolling row clips anything outside it.
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            )}
          >
            {option.label}
          </TabsPrimitive.Tab>
        ))}
      </TabsPrimitive.List>
    </TabsPrimitive.Root>
  );
}
