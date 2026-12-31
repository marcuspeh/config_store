import React from "react";
import { cn } from "../../lib/utils";

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  icon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, icon, ...props }, ref) => (
    <div className="relative flex w-full items-center">
      {icon ? (
        <div className="pointer-events-none absolute left-3.5 text-neutral">
          {icon}
        </div>
      ) : null}
      <input
        ref={ref}
        className={cn(
          "flex w-full rounded-md border border-border bg-surface px-3.5 py-2.5 text-sm text-ink transition-colors placeholder:text-neutral focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/[0.12] disabled:cursor-not-allowed disabled:opacity-50 read-only:cursor-not-allowed read-only:border-border read-only:bg-background read-only:text-ink-secondary aria-[invalid=true]:border-error",
          icon && "pl-10",
          className,
        )}
        {...props}
      />
    </div>
  ),
);
Input.displayName = "Input";

interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  icon?: React.ReactNode;
}

// Same visual language as Input but multi-line — config values are
// frequently JSON/YAML blobs.
export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, icon, ...props }, ref) => (
    <div className="relative flex w-full items-start">
      {icon ? (
        <div className="pointer-events-none absolute left-3.5 top-3 text-neutral">
          {icon}
        </div>
      ) : null}
      <textarea
        ref={ref}
        className={cn(
          "block w-full rounded-md border border-border bg-surface px-3.5 py-2.5 text-sm text-ink transition-colors placeholder:text-neutral focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/[0.12] disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-error",
          icon && "pl-10",
          className,
        )}
        {...props}
      />
    </div>
  ),
);
Textarea.displayName = "Textarea";
