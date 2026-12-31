import React from "react";
import { motion, type HTMLMotionProps } from "framer-motion";
import { cn } from "../../lib/utils";

type Variant = "primary" | "secondary" | "danger" | "ghost";
type Size = "sm" | "md" | "lg";

interface ButtonProps extends HTMLMotionProps<"button"> {
  variant?: Variant;
  size?: Size;
}

const variants: Record<Variant, string> = {
  primary:
    "bg-primary text-surface border border-transparent hover:bg-primary-hover hover:shadow-button-primary",
  secondary: "bg-transparent text-ink border border-border hover:bg-ink/[0.04]",
  danger: "bg-transparent text-error border border-error hover:bg-error/10",
  ghost: "bg-transparent text-ink-secondary hover:text-ink",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-small",
  md: "h-[38px] px-4 text-small",
  lg: "h-11 px-6 text-body",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", disabled, ...props }, ref) => (
    <motion.button
      ref={ref}
      whileHover={disabled ? undefined : { y: -1 }}
      whileTap={disabled ? undefined : { scale: 0.98 }}
      className={cn(
        "inline-flex items-center justify-center rounded-md font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/[0.12] disabled:pointer-events-none disabled:opacity-50",
        variants[variant],
        sizes[size],
        className,
      )}
      disabled={disabled}
      {...props}
    />
  ),
);
Button.displayName = "Button";
