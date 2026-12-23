import { Link } from "react-router-dom";
import type { OpportunityListItem } from "../../api/types";
import {
  DecisionBadge,
  LifecycleBadge,
} from "../../components/ui/StatusBadge";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/ui/StateViews";
import { formatCompensation, formatMarket } from "../../lib/format";

interface RecommendedTableProps {
  readonly items: readonly OpportunityListItem[] | undefined;
  readonly isLoading: boolean;
  readonly errorMessage: string | null;
  readonly onRetry: () => void;
}

export function RecommendedTable({
  items,
  isLoading,
  errorMessage,
  onRetry,
}: RecommendedTableProps) {
  return (
    <section
      aria-labelledby="recommended-heading"
      className="min-w-0 rounded-lg border border-[#E6E4DF] bg-white"
    >
      <div className="flex items-center justify-between border-b border-[#EFEDE8] px-4 py-2.5">
        <h2
          id="recommended-heading"
          className="text-[13px] font-semibold text-[#171717]"
        >
          Recommended opportunities
        </h2>
        <Link
          to="/opportunities?decision=SHORTLIST"
          className="text-[12px] font-medium text-[#1D4ED8] hover:underline"
        >
          View all
        </Link>
      </div>

      {isLoading ? (
        <LoadingState label="Loading recommended opportunities…" />
      ) : errorMessage ? (
        <ErrorState
          title="Could not load shortlisted roles"
          message={errorMessage}
          onRetry={onRetry}
        />
      ) : !items || items.length === 0 ? (
        <EmptyState
          title="No shortlisted roles"
          description="Opportunities marked shortlisted and not closed or already applied will appear here."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#EFEDE8] bg-[#FAF9F7] text-[11px] font-medium uppercase tracking-wide text-[#76746E]">
                <th scope="col" className="px-4 py-2 font-medium">
                  Company
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Role
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Market
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Compensation
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Decision
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEDE8]">
              {items.map((item) => {
                const compensation = formatCompensation(
                  item.pay,
                  item.amountInr,
                );
                const isUnpaid = item.pay === "unpaid";
                return (
                  <tr key={item.id} className="hover:bg-[#FAF9F7]/70">
                    <td className="px-4 py-2.5 font-medium text-[#171717]">
                      {item.employer}
                    </td>
                    <td className="px-4 py-2.5">
                      <Link
                        to={`/opportunities?decision=SHORTLIST&selected=${item.id}`}
                        className="font-medium text-[#171717] hover:text-[#1D4ED8] hover:underline"
                      >
                        {item.title ?? "Untitled role"}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#76746E]">
                        <span className="tabular-nums">{item.requisition}</span>
                        <span>·</span>
                        <LifecycleBadge status={item.lifecycleStatus} />
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-[#5C5B57]">
                      {formatMarket(item.market)}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">
                      {isUnpaid ? (
                        <span className="font-medium text-[#92400E]">
                          Unpaid
                        </span>
                      ) : item.pay === "monthly_inr" &&
                        item.amountInr !== null ? (
                        <span className="text-[#171717]">{compensation}</span>
                      ) : (
                        <span className="text-[#76746E]">{compensation}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <DecisionBadge decision={item.effectiveDecision} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
