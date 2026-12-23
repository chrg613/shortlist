import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react";

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 px-4 py-6 text-sm text-[#5C5B57]"
    >
      <Loader2
        size={15}
        className="animate-spin text-[#76746E]"
        aria-hidden="true"
      />
      <span>{label}</span>
    </div>
  );
}

interface ErrorStateProps {
  readonly title?: string;
  readonly message: string;
  readonly onRetry?: () => void;
}

export function ErrorState({
  title = "Unable to load data",
  message,
  onRetry,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2.5 px-4 py-5 text-sm sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle
          size={16}
          className="mt-0.5 shrink-0 text-[#991B1B]"
          aria-hidden="true"
        />
        <div>
          <p className="font-medium text-[#171717]">{title}</p>
          <p className="mt-0.5 text-[13px] text-[#5C5B57]">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#E6E4DF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#FAF9F7]"
        >
          <RefreshCw size={12} aria-hidden="true" />
          Retry
        </button>
      ) : null}
    </div>
  );
}

interface EmptyStateProps {
  readonly title: string;
  readonly description: string;
}

export function EmptyState({ title, description }: EmptyStateProps) {
  return (
    <div className="flex items-start gap-2.5 px-4 py-6 text-sm">
      <Inbox
        size={16}
        className="mt-0.5 shrink-0 text-[#76746E]"
        aria-hidden="true"
      />
      <div>
        <p className="font-medium text-[#171717]">{title}</p>
        <p className="mt-0.5 text-[13px] text-[#5C5B57]">{description}</p>
      </div>
    </div>
  );
}
