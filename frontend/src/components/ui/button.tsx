import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import type { ComponentProps } from "react";
const styles = cva(
  "inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50",
  {
    variants: {
      variant: { default: "primary", outline: "outline-btn", ghost: "ghost" },
    },
    defaultVariants: { variant: "default" },
  },
);
export function Button({
  variant,
  asChild,
  className = "",
  ...props
}: ComponentProps<"button"> & {
  asChild?: boolean;
  variant?: "default" | "outline" | "ghost";
}) {
  const Component = asChild ? Slot : "button";
  return <Component className={styles({ variant, className })} {...props} />;
}
