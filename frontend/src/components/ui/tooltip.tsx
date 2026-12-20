import * as Primitive from "@radix-ui/react-tooltip";
import type { ComponentProps } from "react";

export const TooltipProvider = Primitive.Provider;
export const Tooltip = Primitive.Root;
export const TooltipTrigger = Primitive.Trigger;
export function TooltipContent({
  sideOffset = 5,
  ...props
}: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={sideOffset}
        className="z-50 max-w-xs rounded-md px-3 py-2 text-xs shadow-md bg-[var(--ink)] text-[var(--bg)]"
        {...props}
      />
    </Primitive.Portal>
  );
}
