import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Inbox,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiClientError } from "../api/client";
import { useCompaniesQuery } from "../api/queries";
import type { CompanyQueryParams } from "../api/types";
import { PageHeader } from "../components/layout/PageHeader";
import { ErrorState } from "../components/ui/StateViews";
import {
  CompanyDetailsDrawer,
  VerificationBadge,
} from "../features/companies/CompanyDetailsDrawer";
import { formatDateTime } from "../lib/format";

const VALID_PAGE_SIZES = new Set<number>([10, 20, 50]);

function parsePositiveInt(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

function parseUrlState(searchParams: URLSearchParams) {
  const search = searchParams.get("search")?.trim() ?? "";
  const page = parsePositiveInt(searchParams.get("page")) ?? 1;
  const rawPageSize = parsePositiveInt(searchParams.get("pageSize")) ?? 20;
  const pageSize = VALID_PAGE_SIZES.has(rawPageSize) ? rawPageSize : 20;
  const selectedId = parsePositiveInt(searchParams.get("selected"));
  return { search, page, pageSize, selectedId };
}

export function CompaniesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const state = useMemo(() => parseUrlState(searchParams), [searchParams]);
  const [searchDraft, setSearchDraft] = useState(state.search);

  useEffect(() => {
    setSearchDraft(state.search);
  }, [state.search]);

  const updateParams = useCallback(
    (
      updates: Partial<{
        search: string;
        page: number;
        pageSize: number;
        selected: number | null;
      }>,
      replace = false,
    ) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (updates.search !== undefined) {
            const trimmed = updates.search.trim();
            if (trimmed.length === 0) next.delete("search");
            else next.set("search", trimmed);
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
        },
        { replace },
      );
    },
    [setSearchParams],
  );

  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === state.search) return;
    const timer = window.setTimeout(() => {
      updateParams({ search: trimmed, page: 1 }, true);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchDraft, state.search, updateParams]);

  const queryParams = useMemo<CompanyQueryParams>(
    () => ({
      page: state.page,
      pageSize: state.pageSize,
      ...(state.search ? { search: state.search } : {}),
    }),
    [state.page, state.pageSize, state.search],
  );

  const companiesQuery = useCompaniesQuery(queryParams);
  const items = companiesQuery.data?.data ?? [];
  const meta = companiesQuery.data?.meta;

  const selectedCompany =
    state.selectedId !== null
      ? (items.find((c) => c.id === state.selectedId) ?? null)
      : null;

  const handleRefresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["companies"] });
  }, [queryClient]);

  const errorMessage =
    companiesQuery.error instanceof ApiClientError
      ? companiesQuery.error.message
      : companiesQuery.error
        ? "Could not load companies from the local API."
        : null;

  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 1;
  const startIndex = total === 0 ? 0 : (state.page - 1) * state.pageSize + 1;
  const endIndex = Math.min(state.page * state.pageSize, total);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Companies"
        onRefresh={handleRefresh}
        isRefreshing={companiesQuery.isFetching}
        lastUpdatedAt={
          companiesQuery.dataUpdatedAt > 0
            ? companiesQuery.dataUpdatedAt
            : null
        }
      />

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E6E4DF] bg-white p-2.5">
        <div className="relative min-w-[220px] flex-1">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#76746E]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search company name or domain…"
            aria-label="Search companies by name or domain"
            className="h-8 w-full rounded-md border border-[#E6E4DF] bg-[#FAF9F7] pl-8 pr-3 text-[12px] text-[#171717] placeholder:text-[#76746E] focus:bg-white"
          />
        </div>
        {state.search ? (
          <button
            type="button"
            onClick={() => {
              setSearchDraft("");
              updateParams({ search: "", page: 1 });
            }}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E6E4DF] bg-[#FAF9F7] px-2.5 text-[12px] font-medium text-[#5C5B57] hover:bg-[#F1EFEA] hover:text-[#171717]"
          >
            <X size={13} aria-hidden="true" />
            Clear search
          </button>
        ) : null}
        <span className="px-1 text-[12px] tabular-nums text-[#5C5B57]">
          {total} {total === 1 ? "company" : "companies"}
        </span>
      </div>

      {companiesQuery.isLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="overflow-hidden rounded-lg border border-[#E6E4DF] bg-white"
        >
          <div className="border-b border-[#EFEDE8] bg-[#FAF9F7] px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-[#76746E]">
            Loading companies…
          </div>
          <div className="divide-y divide-[#EFEDE8]">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-4 px-4 py-3">
                <div className="h-3.5 w-32 rounded bg-[#EFEDE8]" />
                <div className="h-5 w-20 rounded-md bg-[#EFEDE8]" />
                <div className="ml-auto h-3.5 w-12 rounded bg-[#EFEDE8]" />
              </div>
            ))}
          </div>
        </div>
      ) : errorMessage ? (
        <div className="rounded-lg border border-[#E6E4DF] bg-white">
          <ErrorState
            title="Could not load companies"
            message={errorMessage}
            onRetry={() => void companiesQuery.refetch()}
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
                No matching companies
              </p>
              <p className="mt-0.5 text-[12px] text-[#5C5B57]">
                {state.search
                  ? "Try clearing your search to view all tracked employers."
                  : "No companies are stored in this database yet."}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-[#E6E4DF] bg-white">
          <div className="flex items-center justify-between border-b border-[#EFEDE8] px-4 py-2 text-[12px] text-[#5C5B57]">
            <span className="tabular-nums">
              Showing {startIndex}–{endIndex} of {total}
            </span>
            {companiesQuery.isFetching ? (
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
            <table className="w-full min-w-[620px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#EFEDE8] bg-[#FAF9F7] text-[11px] font-medium uppercase tracking-wide text-[#76746E]">
                  <th scope="col" className="px-4 py-2 font-medium">
                    Company
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Verification
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Official domain
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Opportunities
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Updated
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEDE8]">
                {items.map((company) => {
                  const isSelected = state.selectedId === company.id;
                  return (
                    <tr
                      key={company.id}
                      onClick={() => updateParams({ selected: company.id })}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-[#EFF6FF]/80" : "hover:bg-[#FAF9F7]"
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateParams({ selected: company.id });
                          }}
                          className="text-left font-medium text-[#171717] hover:text-[#1D4ED8] hover:underline"
                        >
                          {company.displayName}
                        </button>
                      </td>
                      <td className="px-4 py-2.5">
                        <VerificationBadge status={company.verificationStatus} />
                      </td>
                      <td className="px-4 py-2.5 text-[12px] text-[#5C5B57]">
                        {company.officialDomain ?? "Not recorded"}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium text-[#171717]">
                        {company.opportunityCount}
                      </td>
                      <td className="px-4 py-2.5 text-[12px] tabular-nums text-[#5C5B57]">
                        {formatDateTime(company.updatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-2 border-t border-[#EFEDE8] bg-[#FAF9F7] px-4 py-2 text-[12px] text-[#5C5B57] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <label htmlFor="companies-page-size" className="text-[#76746E]">
                Rows per page
              </label>
              <select
                id="companies-page-size"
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

      {selectedCompany ? (
        <CompanyDetailsDrawer
          company={selectedCompany}
          onClose={() => updateParams({ selected: null })}
        />
      ) : null}
    </div>
  );
}
