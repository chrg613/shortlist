import {PrivateApplications} from "./PreparePage";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Inbox, Loader2, X } from "lucide-react";
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiClientError } from "../api/client";
import { queryKeys, useApplicationsQuery } from "../api/queries";
import type { ApplicationQueryParams, ApplicationStatus } from "../api/types";
import { PageHeader } from "../components/layout/PageHeader";
import { ErrorState } from "../components/ui/StateViews";
import { ApplicationStatusBadge } from "../components/ui/StatusBadge";
import { ApplicationDetailsDrawer } from "../features/applications/ApplicationDetailsDrawer";
import { formatDateTime, formatShortDate } from "../lib/format";

const VALID_STATUSES = new Set<ApplicationStatus>([
  "submitted",
  "assessment",
  "interview",
  "offer",
  "rejected",
  "withdrawn",
]);
const VALID_PAGE_SIZES = new Set<number>([10, 20, 50]);

function parsePositiveInt(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

function parseUrlState(searchParams: URLSearchParams): {
  status: ApplicationStatus | "";
  page: number;
  pageSize: number;
  selectedId: number | null;
} {
  const rawStatus = searchParams.get("status") ?? "";
  const status: ApplicationStatus | "" = VALID_STATUSES.has(
    rawStatus as ApplicationStatus,
  )
    ? (rawStatus as ApplicationStatus)
    : "";
  const page = parsePositiveInt(searchParams.get("page")) ?? 1;
  const rawPageSize = parsePositiveInt(searchParams.get("pageSize")) ?? 20;
  const pageSize = VALID_PAGE_SIZES.has(rawPageSize) ? rawPageSize : 20;
  const selectedId = parsePositiveInt(searchParams.get("selected"));
  return { status, page, pageSize, selectedId };
}

export function ApplicationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const state = useMemo(() => parseUrlState(searchParams), [searchParams]);

  const updateParams = useCallback(
    (
      updates: Partial<{
        status: ApplicationStatus | "";
        page: number;
        pageSize: number;
        selected: number | null;
      }>,
    ) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (updates.status !== undefined) {
          if (updates.status.length === 0) next.delete("status");
          else next.set("status", updates.status);
        }
        if (updates.page !== undefined) {
          if (updates.page <= 1) next.delete("page");
          else next.set("page", String(updates.page));
        }
        if (updates.pageSize !== undefined) {
          if (updates.pageSize === 20) next.delete("pageSize");
          else next.set("pageSize", String(updates.pageSize));
        }
        if (updates.selected !== undefined) {
          if (updates.selected === null) next.delete("selected");
          else next.set("selected", String(updates.selected));
        }
        return next;
      });
    },
    [setSearchParams],
  );

  const queryParams = useMemo<ApplicationQueryParams>(
    () => ({
      page: state.page,
      pageSize: state.pageSize,
      ...(state.status ? { status: state.status } : {}),
    }),
    [state.page, state.pageSize, state.status],
  );

  const appsQuery = useApplicationsQuery(queryParams);
  const items = appsQuery.data?.data ?? [];
  const meta = appsQuery.data?.meta;

  const handleRefresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.applicationsAll });
  }, [queryClient]);

  const errorMessage =
    appsQuery.error instanceof ApiClientError
      ? appsQuery.error.message
      : appsQuery.error
        ? "Could not load applications from the local API."
        : null;

  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 1;
  const startIndex = total === 0 ? 0 : (state.page - 1) * state.pageSize + 1;
  const endIndex = Math.min(state.page * state.pageSize, total);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Applications"
        onRefresh={handleRefresh}
        isRefreshing={appsQuery.isFetching}
        lastUpdatedAt={
          appsQuery.dataUpdatedAt > 0 ? appsQuery.dataUpdatedAt : null
        }
      />
      <PrivateApplications/>
      <h2 className="text-sm font-semibold">Separate dashboard records · includes demo data in demo mode</h2>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6E4DF] bg-white p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by application status"
            value={state.status}
            onChange={(e) =>
              updateParams({
                status: e.target.value as ApplicationStatus | "",
                page: 1,
              })
            }
            className="h-8 rounded-md border border-[#E6E4DF] bg-white px-2.5 text-[12px] text-[#171717] hover:border-[#D4D1CA]"
          >
            <option value="">All statuses</option>
            <option value="submitted">Submitted</option>
            <option value="assessment">Assessment</option>
            <option value="interview">Interview</option>
            <option value="offer">Offer</option>
            <option value="rejected">Rejected</option>
            <option value="withdrawn">Withdrawn</option>
          </select>

          {state.status ? (
            <button
              type="button"
              onClick={() => updateParams({ status: "", page: 1 })}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E6E4DF] bg-[#FAF9F7] px-2.5 text-[12px] font-medium text-[#5C5B57] hover:bg-[#F1EFEA] hover:text-[#171717]"
            >
              <X size={13} aria-hidden="true" />
              Clear filter
            </button>
          ) : null}
        </div>

        <span className="px-1 text-[12px] tabular-nums text-[#5C5B57]">
          {total} {total === 1 ? "application" : "applications"}
        </span>
      </div>

      {/* Results table */}
      {appsQuery.isLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="overflow-hidden rounded-lg border border-[#E6E4DF] bg-white"
        >
          <div className="border-b border-[#EFEDE8] bg-[#FAF9F7] px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-[#76746E]">
            Loading applications…
          </div>
          <div className="divide-y divide-[#EFEDE8]">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-4 px-4 py-3">
                <div className="h-3.5 w-28 rounded bg-[#EFEDE8]" />
                <div className="h-3.5 w-40 rounded bg-[#EFEDE8]" />
                <div className="ml-auto h-5 w-20 rounded-md bg-[#EFEDE8]" />
              </div>
            ))}
          </div>
        </div>
      ) : errorMessage ? (
        <div className="rounded-lg border border-[#E6E4DF] bg-white">
          <ErrorState
            title="Could not load applications"
            message={errorMessage}
            onRetry={() => void appsQuery.refetch()}
          />
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-[#E6E4DF] bg-white px-5 py-8 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Inbox
              size={16}
              className="mt-0.5 shrink-0 text-[#76746E]"
              aria-hidden="true"
            />
            <div>
              <p className="text-[13px] font-medium text-[#171717]">
                No applications found
              </p>
              <p className="mt-0.5 text-[12px] text-[#5C5B57]">
                {state.status
                  ? "No applications match the selected status filter."
                  : "Record an existing application from an opportunity details drawer to track it here."}
              </p>
            </div>
          </div>
          {state.status ? (
            <button
              type="button"
              onClick={() => updateParams({ status: "", page: 1 })}
              className="rounded-md border border-[#E6E4DF] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#171717] hover:bg-[#FAF9F7]"
            >
              Clear filter
            </button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-[#E6E4DF] bg-white">
          <div className="flex items-center justify-between border-b border-[#EFEDE8] px-4 py-2 text-[12px] text-[#5C5B57]">
            <span className="tabular-nums">
              Showing {startIndex}–{endIndex} of {total}
            </span>
            {appsQuery.isFetching ? (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1.5 text-[11px] text-[#76746E]"
              >
                <Loader2
                  size={12}
                  className="animate-spin"
                  aria-hidden="true"
                />
                Updating…
              </span>
            ) : null}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#EFEDE8] bg-[#FAF9F7] text-[11px] font-medium uppercase tracking-wide text-[#76746E]">
                  <th scope="col" className="px-4 py-2 font-medium">
                    Company
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Position
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Current status
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Submission date
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Last update
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEDE8]">
                {items.map((app) => {
                  const submittedLabel = formatShortDate(app.submittedAt);
                  const isSelected = state.selectedId === app.id;
                  return (
                    <tr
                      key={app.id}
                      onClick={() => updateParams({ selected: app.id })}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-[#EFF6FF]/80" : "hover:bg-[#FAF9F7]"
                      }`}
                    >
                      <td className="px-4 py-2.5 font-medium text-[#171717]">
                        {app.employer}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="text-[#171717]">
                          {app.jobTitle ?? "Untitled role"}
                        </div>
                        <div className="mt-0.5 text-[11px] tabular-nums text-[#76746E]">
                          {app.requisition}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <ApplicationStatusBadge status={app.status} />
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-[12px]">
                        {submittedLabel ? (
                          <span className="text-[#5C5B57]">
                            {submittedLabel}
                          </span>
                        ) : (
                          <span className="text-[#76746E]">Not recorded</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-[12px] text-[#5C5B57]">
                        {formatDateTime(app.updatedAt)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateParams({ selected: app.id });
                          }}
                          className="text-[12px] font-medium text-[#1D4ED8] hover:underline"
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-2 border-t border-[#EFEDE8] bg-[#FAF9F7] px-4 py-2 text-[12px] text-[#5C5B57] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <label htmlFor="apps-page-size" className="text-[#76746E]">
                Rows per page
              </label>
              <select
                id="apps-page-size"
                value={state.pageSize}
                onChange={(e) =>
                  updateParams({ pageSize: Number(e.target.value), page: 1 })
                }
                className="h-7 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] text-[#171717]"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="tabular-nums text-[#76746E]">
                Page {state.page} of {Math.max(1, totalPages)}
              </span>
              <button
                type="button"
                disabled={state.page <= 1}
                onClick={() => updateParams({ page: state.page - 1 })}
                aria-label="Previous page"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] font-medium text-[#171717] hover:bg-[#F1EFEA] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ChevronLeft size={13} aria-hidden="true" />
                Prev
              </button>
              <button
                type="button"
                disabled={state.page >= totalPages}
                onClick={() => updateParams({ page: state.page + 1 })}
                aria-label="Next page"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] font-medium text-[#171717] hover:bg-[#F1EFEA] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
                <ChevronRight size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {state.selectedId !== null ? (
        <ApplicationDetailsDrawer
          applicationId={state.selectedId}
          onClose={() => updateParams({ selected: null })}
        />
      ) : null}
    </div>
  );
}
