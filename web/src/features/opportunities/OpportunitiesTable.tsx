import { ChevronLeft, ChevronRight, Inbox, Loader2 } from "lucide-react";
import type { OpportunityListItem, PaginationMeta } from "../../api/types";
import { ErrorState } from "../../components/ui/StateViews";
import {
  DecisionBadge,
  LifecycleBadge,
} from "../../components/ui/StatusBadge";
import {
  formatCompensation,
  formatMarket,
  formatPpoCompact,
} from "../../lib/format";

interface OpportunitiesTableProps {
  readonly items: readonly OpportunityListItem[] | undefined;
  readonly meta: PaginationMeta | undefined;
  readonly isLoading: boolean;
  readonly isFetching: boolean;
  readonly errorMessage: string | null;
  readonly activeId: number | null;
  readonly focusedId: number | null;
  readonly hasActiveFilters: boolean;
  readonly pageSize: number;
  readonly onSelect: (id: number) => void;
  readonly onPageChange: (page: number) => void;
  readonly onPageSizeChange: (pageSize: number) => void;
  readonly onClearFilters: () => void;
  readonly onRetry: () => void;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5] as const;

export function OpportunitiesTable({
  items,
  meta,
  isLoading,
  isFetching,
  errorMessage,
  activeId,
  focusedId,
  hasActiveFilters,
  pageSize,
  onSelect,
  onPageChange,
  onPageSizeChange,
  onClearFilters,
  onRetry,
}: OpportunitiesTableProps) {
  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Loading opportunities"
        className="overflow-hidden rounded-lg border border-[#E6E4DF] bg-white"
      >
        <div className="border-b border-[#EFEDE8] bg-[#FAF9F7] px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-[#76746E]">
          Loading opportunities…
        </div>
        <div className="divide-y divide-[#EFEDE8]">
          {SKELETON_ROWS.map((row) => (
            <div key={row} className="flex items-center gap-4 px-4 py-3">
              <div className="h-3.5 w-28 rounded bg-[#EFEDE8]" />
              <div className="h-3.5 w-44 rounded bg-[#EFEDE8]" />
              <div className="h-3.5 w-14 rounded bg-[#EFEDE8]" />
              <div className="h-3.5 w-24 rounded bg-[#EFEDE8]" />
              <div className="ml-auto h-5 w-20 rounded-md bg-[#EFEDE8]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="rounded-lg border border-[#E6E4DF] bg-white">
        <ErrorState
          title="Could not load opportunities"
          message={errorMessage}
          onRetry={onRetry}
        />
      </div>
    );
  }

  if (!items || items.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-lg border border-[#E6E4DF] bg-white px-5 py-8 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <Inbox
            size={16}
            className="mt-0.5 shrink-0 text-[#76746E]"
            aria-hidden="true"
          />
          <div>
            <p className="text-[13px] font-medium text-[#171717]">
              No matching opportunities
            </p>
            <p className="mt-0.5 text-[12px] text-[#5C5B57]">
              {hasActiveFilters
                ? "Try adjusting or clearing your filters to see more results."
                : "No opportunities are stored in this database yet."}
            </p>
          </div>
        </div>
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={onClearFilters}
            className="rounded-md border border-[#E6E4DF] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#171717] hover:bg-[#FAF9F7]"
          >
            Clear filters
          </button>
        ) : null}
      </div>
    );
  }

  const page = meta?.page ?? 1;
  const totalPages = meta?.totalPages ?? 1;
  const total = meta?.total ?? items.length;
  const startIndex = (page - 1) * pageSize + 1;
  const endIndex = Math.min(page * pageSize, total);

  return (
    <div className="overflow-hidden rounded-lg border border-[#E6E4DF] bg-white">
      <div className="flex items-center justify-between border-b border-[#EFEDE8] px-4 py-2 text-[12px] text-[#5C5B57]">
        <span className="tabular-nums">
          Showing {startIndex}–{endIndex} of {total}
        </span>
        {isFetching ? (
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-1.5 text-[11px] text-[#76746E]"
          >
            <Loader2 size={12} className="animate-spin" aria-hidden="true" />
            Updating…
          </span>
        ) : (
          <span className="hidden text-[11px] text-[#76746E] sm:inline">
            Shortcuts: / search · J/K move · Enter open
          </span>
        )}
      </div>

      <div
        className={`overflow-x-auto transition-opacity ${isFetching ? "opacity-70" : "opacity-100"}`}
      >
        <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-[#EFEDE8] bg-[#FAF9F7] text-[11px] font-medium uppercase tracking-wide text-[#76746E]">
              <th scope="col" className="px-4 py-2 font-medium">
                Company
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                Position
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                Market
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                Compensation
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                PPO
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                Decision
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                Availability
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFEDE8]">
            {items.map((item) => {
              const isSelected = activeId === item.id;
              const isFocused = focusedId === item.id;
              const compensation = formatCompensation(item.pay, item.amountInr);
              const isUnpaid = item.pay === "unpaid";

              return (
                <tr
                  key={item.id}
                  data-opportunity-row={item.id}
                  aria-selected={isSelected || isFocused}
                  className={`cursor-pointer transition-colors ${
                    isSelected
                      ? "bg-[#EFF6FF]/80"
                      : isFocused
                        ? "bg-[#FAF9F7] ring-1 ring-inset ring-[#2563EB]/40"
                        : "hover:bg-[#FAF9F7]"
                  }`}
                  onClick={() => onSelect(item.id)}
                >
                  <td className="px-4 py-2.5 font-medium text-[#171717]">
                    {item.employer}
                  </td>
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect(item.id);
                      }}
                      className="text-left font-medium text-[#171717] hover:text-[#1D4ED8] hover:underline"
                    >
                      {item.title ?? "Untitled role"}
                    </button>
                    <div className="mt-0.5 text-[11px] tabular-nums text-[#76746E]">
                      {item.requisition}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-[#5C5B57]">
                    {formatMarket(item.market)}
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">
                    {isUnpaid ? (
                      <span className="font-medium text-[#92400E]">Unpaid</span>
                    ) : item.pay === "monthly_inr" &&
                      item.amountInr !== null ? (
                      <span className="text-[#171717]">{compensation}</span>
                    ) : (
                      <span className="text-[#76746E]">{compensation}</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-[12px] text-[#5C5B57]">
                    {formatPpoCompact(item.ppo)}
                  </td>
                  <td className="px-4 py-2.5">
                    <DecisionBadge decision={item.effectiveDecision} />
                  </td>
                  <td className="px-4 py-2.5">
                    <LifecycleBadge status={item.lifecycleStatus} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-2 border-t border-[#EFEDE8] bg-[#FAF9F7] px-4 py-2 text-[12px] text-[#5C5B57] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <label htmlFor="page-size-select" className="text-[#76746E]">
            Rows per page
          </label>
          <select
            id="page-size-select"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="h-7 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] text-[#171717]"
          >
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="tabular-nums text-[#76746E]">
            Page {page} of {Math.max(1, totalPages)}
          </span>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Previous page"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] font-medium text-[#171717] hover:bg-[#F1EFEA] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ChevronLeft size={13} aria-hidden="true" />
            Prev
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            aria-label="Next page"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] font-medium text-[#171717] hover:bg-[#F1EFEA] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next
            <ChevronRight size={13} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
