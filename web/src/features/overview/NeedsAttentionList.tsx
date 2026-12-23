import { AlertCircle } from "lucide-react";
import { Link } from "react-router-dom";
import type { OpportunityListItem } from "../../api/types";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/ui/StateViews";
import {
  formatMarket,
  formatQuestion,
  formatReason,
} from "../../lib/format";

interface NeedsAttentionListProps {
  readonly items: readonly OpportunityListItem[] | undefined;
  readonly isLoading: boolean;
  readonly errorMessage: string | null;
  readonly onRetry: () => void;
}

function getAttentionSummary(item: OpportunityListItem): string {
  const firstQuestion = item.questions[0];
  if (firstQuestion) {
    return formatQuestion(firstQuestion);
  }
  const firstReason = item.reasons[0];
  if (firstReason) {
    return formatReason(firstReason);
  }
  return "Review required";
}

export function NeedsAttentionList({
  items,
  isLoading,
  errorMessage,
  onRetry,
}: NeedsAttentionListProps) {
  return (
    <section
      aria-labelledby="attention-heading"
      className="min-w-0 rounded-lg border border-[#E6E4DF] bg-white"
    >
      <div className="flex items-center justify-between border-b border-[#EFEDE8] px-4 py-2.5">
        <h2
          id="attention-heading"
          className="text-[13px] font-semibold text-[#171717]"
        >
          Needs attention
        </h2>
        <Link
          to="/opportunities?decision=REVIEW"
          className="text-[12px] font-medium text-[#1D4ED8] hover:underline"
        >
          View all
        </Link>
      </div>

      {isLoading ? (
        <LoadingState label="Loading review queue…" />
      ) : errorMessage ? (
        <ErrorState
          title="Could not load review items"
          message={errorMessage}
          onRetry={onRetry}
        />
      ) : !items || items.length === 0 ? (
        <EmptyState
          title="Nothing waiting for review"
          description="Opportunities with unverified sources or unanswered checks will appear here."
        />
      ) : (
        <ul className="divide-y divide-[#EFEDE8]">
          {items.map((item) => (
            <li
              key={item.id}
              className="hover:bg-[#FAF9F7]/70"
            >
              <Link
                to={`/opportunities?decision=REVIEW&selected=${item.id}`}
                className="flex items-start gap-2.5 px-4 py-2.5"
              >
                <AlertCircle
                  size={14}
                  className="mt-1 shrink-0 text-[#B45309]"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <span className="text-[13px] font-medium text-[#171717]">
                      {item.employer}
                    </span>
                    <span className="text-[11px] text-[#76746E]">
                      {formatMarket(item.market)}
                    </span>
                  </div>
                  <p className="truncate text-[12px] text-[#5C5B57]">
                    {item.title ?? "Untitled role"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#92400E]">
                    {getAttentionSummary(item)}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
