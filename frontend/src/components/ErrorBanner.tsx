import type { ReactElement } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
}

// Inline error banner shown when a query fails. PRD §6.1 spec:
// "Error: inline error banner with retry."
export function ErrorBanner({
  message,
  onRetry,
}: ErrorBannerProps): ReactElement {
  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-4 rounded-md border border-error/30 bg-error/10 px-4 py-3 text-small text-error"
    >
      <div className="flex items-center gap-2">
        <AlertCircle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-8 items-center gap-2 rounded-md border border-error bg-transparent px-3 text-small font-medium text-error transition-colors hover:bg-error/10 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/[0.12]"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Retry
        </button>
      ) : null}
    </div>
  );
}
