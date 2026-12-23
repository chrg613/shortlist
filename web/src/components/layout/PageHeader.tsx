import { RefreshCw } from "lucide-react";
import { formatHeaderDate, formatRefreshTime } from "../../lib/format";

interface PageHeaderProps {
  readonly title: string;
  readonly onRefresh?: () => void;
  readonly isRefreshing?: boolean;
  readonly lastUpdatedAt?: number | null;
}

export function PageHeader({
  title,
  onRefresh,
  isRefreshing = false,
  lastUpdatedAt = null,
}: PageHeaderProps) {
  const todayLabel = formatHeaderDate(new Date());

  return (
    <div className="mb-5 flex flex-col gap-3 border-b border-[#E6E4DF] pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-[20px] font-semibold leading-tight tracking-tight text-[#171717]">
          {title}
        </h1>
        <p className="mt-0.5 text-[12px] text-[#5C5B57]">{todayLabel}</p>
      </div>

      {onRefresh ? (
        <div className="flex items-center gap-3">
          {lastUpdatedAt ? (
            <span className="text-[12px] tabular-nums text-[#76746E]">
              Updated {formatRefreshTime(lastUpdatedAt)}
            </span>
          ) : null}
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E4DF] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#171717] transition-colors hover:bg-[#FAF9F7] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              size={13}
              className={isRefreshing ? "animate-spin" : ""}
              aria-hidden="true"
            />
            <span>{isRefreshing ? "Refreshing…" : "Refresh"}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
