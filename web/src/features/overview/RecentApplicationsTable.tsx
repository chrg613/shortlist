import { Link } from "react-router-dom";
import type { ApplicationListItem } from "../../api/types";
import { ApplicationStatusBadge } from "../../components/ui/StatusBadge";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/ui/StateViews";
import { formatShortDate } from "../../lib/format";

interface RecentApplicationsTableProps {
  readonly items: readonly ApplicationListItem[] | undefined;
  readonly isLoading: boolean;
  readonly errorMessage: string | null;
  readonly onRetry: () => void;
}

export function RecentApplicationsTable({
  items,
  isLoading,
  errorMessage,
  onRetry,
}: RecentApplicationsTableProps) {
  return (
    <section
      aria-labelledby="recent-apps-heading"
      className="min-w-0 rounded-lg border border-[#E6E4DF] bg-white"
    >
      <div className="flex items-center justify-between border-b border-[#EFEDE8] px-4 py-2.5">
        <h2
          id="recent-apps-heading"
          className="text-[13px] font-semibold text-[#171717]"
        >
          Recent applications
        </h2>
        <Link
          to="/applications"
          className="text-[12px] font-medium text-[#1D4ED8] hover:underline"
        >
          View all
        </Link>
      </div>

      {isLoading ? (
        <LoadingState label="Loading recent applications…" />
      ) : errorMessage ? (
        <ErrorState
          title="Could not load applications"
          message={errorMessage}
          onRetry={onRetry}
        />
      ) : !items || items.length === 0 ? (
        <EmptyState
          title="No applications recorded"
          description="Applications logged locally will appear here with their current status."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#EFEDE8] bg-[#FAF9F7] text-[11px] font-medium uppercase tracking-wide text-[#76746E]">
                <th scope="col" className="px-4 py-2 font-medium">
                  Company
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Role
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Status
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Submitted
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEDE8]">
              {items.map((app) => {
                const submittedLabel = formatShortDate(app.submittedAt);
                return (
                  <tr key={app.id} className="hover:bg-[#FAF9F7]/70">
                    <td className="px-4 py-2.5">
                      <Link
                        to={`/applications?selected=${app.id}`}
                        className="font-medium text-[#171717] hover:text-[#1D4ED8] hover:underline"
                      >
                        {app.employer}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-[#5C5B57]">
                      {app.jobTitle ?? "Untitled role"}
                    </td>
                    <td className="px-4 py-2.5">
                      <ApplicationStatusBadge status={app.status} />
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-[12px]">
                      {submittedLabel ? (
                        <span className="text-[#5C5B57]">{submittedLabel}</span>
                      ) : (
                        <span className="text-[#76746E]">Not recorded</span>
                      )}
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
