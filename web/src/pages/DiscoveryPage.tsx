import {useTracking} from "./PreparePage";
import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Inbox,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiClientError } from "../api/client";
import {
  queryKeys,
  useDiscoveryJobsQuery,
  useDiscoveryOverviewQuery,
} from "../api/queries";
import type {
  CareerStage,
  DiscoveryJobSort,
  DiscoveryJobsQueryParams,
  EmploymentType,
  WorkMode,
} from "../api/types";
import { PageHeader } from "../components/layout/PageHeader";
import { ErrorState, LoadingState } from "../components/ui/StateViews";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Matches } from "../features/discovery/Matches";
import { DiscoveryDetailsDrawer } from "../features/discovery/DiscoveryDetailsDrawer";
import { formatDateTime, formatMarket, formatShortDate } from "../lib/format";

const VALID_EMPLOYMENT_TYPES = new Set<EmploymentType>([
  "internship",
  "full_time",
  "part_time",
  "contract",
  "temporary",
  "unknown",
]);
const VALID_STAGES = new Set<CareerStage>([
  "student",
  "graduate",
  "experienced",
  "unknown",
]);
const VALID_WORK_MODES = new Set<WorkMode>([
  "onsite",
  "hybrid",
  "remote",
  "unknown",
]);
const VALID_SORTS = new Set<DiscoveryJobSort>([
  "published_desc",
  "published_asc",
  "first_seen_desc",
  "first_seen_asc",
  "last_changed_desc",
  "title_asc",
]);
const VALID_PAGE_SIZES = new Set<number>([10, 20, 50]);

function parsePositiveInt(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

function parseUrlState(searchParams: URLSearchParams) {
  const search = searchParams.get("search")?.trim() ?? "";
  const country = searchParams.get("country")?.trim().toUpperCase() ?? "";
  const rawType = searchParams.get("employmentType") ?? "";
  const employmentType: EmploymentType | "" = VALID_EMPLOYMENT_TYPES.has(
    rawType as EmploymentType,
  )
    ? (rawType as EmploymentType)
    : "";
  const rawStage = searchParams.get("careerStage") ?? "";
  const careerStage: CareerStage | "" = VALID_STAGES.has(
    rawStage as CareerStage,
  )
    ? (rawStage as CareerStage)
    : "";
  const roleFamily = searchParams.get("roleFamily")?.trim() ?? "";
  const rawMode = searchParams.get("workMode") ?? "";
  const workMode: WorkMode | "" = VALID_WORK_MODES.has(rawMode as WorkMode)
    ? (rawMode as WorkMode)
    : "";
  const companyKey = searchParams.get("companyKey")?.trim() ?? "";
  const rawSort = searchParams.get("sort") ?? "";
  const sort: DiscoveryJobSort = VALID_SORTS.has(rawSort as DiscoveryJobSort)
    ? (rawSort as DiscoveryJobSort)
    : "published_desc";
  const page = parsePositiveInt(searchParams.get("page")) ?? 1;
  const rawPageSize = parsePositiveInt(searchParams.get("pageSize")) ?? 20;
  const pageSize = VALID_PAGE_SIZES.has(rawPageSize) ? rawPageSize : 20;
  const selectedId = parsePositiveInt(searchParams.get("selected"));

  return {
    search,
    country,
    employmentType,
    careerStage,
    roleFamily,
    workMode,
    companyKey,
    sort,
    page,
    pageSize,
    selectedId,
  };
}

function formatToken(token: string): string {
  return token.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function freshness(first:string,last:string){
  const now=Date.now();
  const age=now-Date.parse(last);
  const observed=now-Date.parse(first);
  if(!Number.isFinite(age)||age<0||age>3*86400000)return "Unverified · last seen "+(last?.slice(0,10)||"unknown");
  return (observed>=0&&observed<2*86400000?"New to Shortlist":"Previously collected")+" · seen "+last.slice(0,10);
}
export function DiscoveryPage() {
  const tracking=useTracking();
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
        country: string;
        employmentType: EmploymentType | "";
        careerStage: CareerStage | "";
        roleFamily: string;
        workMode: WorkMode | "";
        companyKey: string;
        sort: DiscoveryJobSort;
        page: number;
        pageSize: number;
        selected: number | null;
      }>,
      replace = false,
    ) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const apply = (k: string, v: string | undefined) => {
            if (v === undefined) return;
            if (v.length === 0) next.delete(k);
            else next.set(k, v);
          };

          apply("search", updates.search?.trim());
          apply("country", updates.country);
          apply("employmentType", updates.employmentType);
          apply("careerStage", updates.careerStage);
          apply("roleFamily", updates.roleFamily);
          apply("workMode", updates.workMode);
          apply("companyKey", updates.companyKey);

          if (updates.sort !== undefined) {
            if (updates.sort === "published_desc") next.delete("sort");
            else next.set("sort", updates.sort);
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

  const overviewQuery = useDiscoveryOverviewQuery();
  const isDiscoveryUnavailable =
    overviewQuery.error instanceof ApiClientError &&
    overviewQuery.error.code === "DISCOVERY_UNAVAILABLE";

  const queryParams = useMemo<DiscoveryJobsQueryParams>(
    () => ({
      page: state.page,
      pageSize: state.pageSize,
      sort: state.sort,
      ...(state.search ? { search: state.search } : {}),
      ...(state.country ? { country: state.country } : {}),
      ...(state.employmentType
        ? { employmentType: state.employmentType }
        : {}),
      ...(state.careerStage ? { careerStage: state.careerStage } : {}),
      ...(state.roleFamily ? { roleFamily: state.roleFamily } : {}),
      ...(state.workMode ? { workMode: state.workMode } : {}),
      ...(state.companyKey ? { companyKey: state.companyKey } : {}),
    }),
    [state],
  );

  const jobsQuery = useDiscoveryJobsQuery(
    queryParams,
    overviewQuery.isSuccess,
  );

  const [personal, setPersonal] = useState(() =>
    !!document.querySelector("meta[name=shortlist-hosted]") && !searchParams.toString()
  );
  const [revision, refresh] = useState(0);
  const handleRefresh = useCallback(() => {
    refresh(value => value + 1);
    void queryClient.invalidateQueries({ queryKey: queryKeys.discoveryAll });
  }, [queryClient]);

  const handleClearFilters = useCallback(() => {
    setSearchDraft("");
    updateParams({
      search: "",
      country: "",
      employmentType: "",
      careerStage: "",
      roleFamily: "",
      workMode: "",
      companyKey: "",
      page: 1,
    });
  }, [updateParams]);

  const hasActiveFilters =
    state.search.length > 0 ||
    state.country.length > 0 ||
    state.employmentType.length > 0 ||
    state.careerStage.length > 0 ||
    state.roleFamily.length > 0 ||
    state.workMode.length > 0 ||
    state.companyKey.length > 0;

  const overview = overviewQuery.data;
  const items = jobsQuery.data?.data ?? [];
  const meta = jobsQuery.data?.meta;

  const availableCountries = useMemo(
    () =>
      Object.keys(overview?.countryDistribution ?? {})
        .filter((c) => c !== "UNKNOWN")
        .sort(),
    [overview?.countryDistribution],
  );
  const availableRoleFamilies = useMemo(
    () => Object.keys(overview?.roleFamilyDistribution ?? {}).sort(),
    [overview?.roleFamilyDistribution],
  );

  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 1;
  const startIndex = total === 0 ? 0 : (state.page - 1) * state.pageSize + 1;
  const endIndex = Math.min(state.page * state.pageSize, total);

  const quickChipClass = (active: boolean) =>
    `inline-flex h-7 items-center rounded-md border px-2.5 text-[12px] font-medium transition-colors ${
      active
        ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]"
        : "border-[#E6E4DF] bg-white text-[#5C5B57] hover:bg-[#FAF9F7] hover:text-[#171717]"
    }`;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Discovery"
        onRefresh={handleRefresh}
        isRefreshing={overviewQuery.isFetching || jobsQuery.isFetching}
        lastUpdatedAt={
          jobsQuery.dataUpdatedAt > 0 ? jobsQuery.dataUpdatedAt : null
        }
      />

      <div className="flex gap-2">
        <button className={quickChipClass(!personal)} aria-pressed={!personal} onClick={() => setPersonal(false)}>All discovered jobs</button>
        <button className={quickChipClass(personal)} aria-pressed={personal} onClick={() => setPersonal(true)}>My matches</button>
      </div>
      {overview&&<section className="rounded-xl border border-border bg-white p-4 text-sm" aria-label="Collection health">
        <p>{personal ? "My matches uses your saved profile. The totals below cover the shared job board." : "Everyone sees the same public listings here. Choose My matches for your personal ranking."}</p>
        <strong>{overview.activePostings} active · {overview.distinctPostings} collected</strong>
        <p>Last successful source refresh · {overview.latestSuccessAt?formatDateTime(overview.latestSuccessAt):"None yet"}</p>
        <p>Active means seen on the latest available board in the past 72 hours. Only selected employers are covered. Check the listing before applying.</p>
        {!!overview.failedSources?.length&&<p role="status">Failed or incomplete sources · {overview.failedSources.join(", ")}</p>}
        {!overview.distinctPostings&&<p>Collection is empty. There are no postings to compare yet. This says nothing about your fit.</p>}
      </section>}
      {personal ? overview?.distinctPostings===0?null:<Matches key={revision} /> : overviewQuery.isLoading ? (
        <div className="rounded-lg border border-[#E6E4DF] bg-white">
          <LoadingState label="Loading discovery database…" />
        </div>
      ) : isDiscoveryUnavailable ? (
        <div className="rounded-lg border border-[#E6E4DF] bg-white p-6">
          <div className="flex items-start gap-3">
            <Compass
              size={18}
              className="mt-0.5 shrink-0 text-[#76746E]"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-[14px] font-semibold text-[#171717]">
                Discovery storage is not configured
              </h2>
              <p className="mt-1 text-[13px] text-[#5C5B57]">
                Start the local API with{" "}
                <code className="rounded bg-[#FAF9F7] px-1.5 py-0.5 text-[12px]">
                  DISCOVERY_DB_PATH=data/shortlist-discovery.db
                </code>{" "}
                to browse collected public postings. Existing Opportunities,
                Applications, and Companies remain available.
              </p>
            </div>
          </div>
        </div>
      ) : overviewQuery.error ? (
        <div className="rounded-lg border border-[#E6E4DF] bg-white">
          <ErrorState
            title="Could not load discovery overview"
            message={
              overviewQuery.error instanceof ApiClientError
                ? overviewQuery.error.message
                : "Request failed."
            }
            onRetry={() => void overviewQuery.refetch()}
          />
        </div>
      ) : overview ? (
        <>
          {/* Clear visual distinction from evaluated synthetic opportunities */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6E4DF] bg-white px-4 py-2.5 text-[12px]">
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge
                label="Collected public postings · Not evaluated"
                tone="neutral"
                icon={<Compass size={12} strokeWidth={2} />}
              />
              <span className="tabular-nums text-[#5C5B57]">
                <strong className="font-semibold text-[#171717]">
                  {overview.distinctPostings}
                </strong>{" "}
                postings across {overview.sources.length} sources
              </span>
              <span className="text-[#76746E]">
                Last discovery:{" "}
                {overview.latestSuccessAt
                  ? formatDateTime(overview.latestSuccessAt)
                  : "Never"}
              </span>
            </div>
            <span className="text-[11px] text-[#76746E]">
              Refresh reloads saved results. Collection runs separately.
            </span>
          </div>

          {/* Compact quick filters */}
          <div
            role="group"
            aria-label="Quick filters"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              onClick={handleClearFilters}
              className={quickChipClass(!hasActiveFilters)}
            >
              All openings ({overview.distinctPostings})
            </button>
            <button
              type="button"
              onClick={() =>
                updateParams({
                  employmentType:
                    state.employmentType === "internship" ? "" : "internship",
                  careerStage: "",
                  page: 1,
                })
              }
              className={quickChipClass(state.employmentType === "internship")}
            >
              Internships ({overview.internshipCount})
            </button>
            <button
              type="button"
              onClick={() =>
                updateParams({
                  careerStage:
                    state.careerStage === "graduate" ? "" : "graduate",
                  employmentType: "",
                  page: 1,
                })
              }
              className={quickChipClass(state.careerStage === "graduate")}
            >
              Graduate roles ({overview.graduateCount})
            </button>
            {availableCountries.slice().sort((a,b) =>
              (overview.countryDistribution[b] ?? 0) - (overview.countryDistribution[a] ?? 0)
            ).slice(0,5).map(code => <button key={code} type="button"
              onClick={() => updateParams({ country: state.country === code ? "" : code, page: 1 })}
              className={quickChipClass(state.country === code)}>
              {formatMarket(code)} ({overview.countryDistribution[code] ?? 0})
            </button>)}
          </div>

          {/* Main filter controls */}
          <div
            role="search"
            aria-label="Filter discovered postings"
            className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E6E4DF] bg-white p-2.5"
          >
            <div className="relative min-w-[200px] flex-1">
              <Search
                size={14}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#76746E]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search title or employer…"
                aria-label="Search discovered postings by title or employer"
                className="h-8 w-full rounded-md border border-[#E6E4DF] bg-[#FAF9F7] pl-8 pr-3 text-[12px] text-[#171717] placeholder:text-[#76746E] focus:bg-white"
              />
            </div>

            <select
              aria-label="Filter by country"
              value={state.country}
              onChange={(e) =>
                updateParams({ country: e.target.value, page: 1 })
              }
              className="h-8 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] text-[#171717]"
            >
              <option value="">All countries</option>
              {availableCountries.map((code) => (
                <option key={code} value={code}>
                  {formatMarket(code)} ({code})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by employment type"
              value={state.employmentType}
              onChange={(e) =>
                updateParams({
                  employmentType: e.target.value as EmploymentType | "",
                  page: 1,
                })
              }
              className="h-8 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] text-[#171717]"
            >
              <option value="">All types</option>
              <option value="internship">Internship</option>
              <option value="part_time">Part-time</option>
              <option value="full_time">Full-time</option>
              <option value="contract">Contract</option>
              <option value="temporary">Temporary</option>
              <option value="unknown">Unknown</option>
            </select>

            <select
              aria-label="Filter by career stage"
              value={state.careerStage}
              onChange={(e) =>
                updateParams({
                  careerStage: e.target.value as CareerStage | "",
                  page: 1,
                })
              }
              className="h-8 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] text-[#171717]"
            >
              <option value="">All stages</option>
              <option value="student">Student</option>
              <option value="graduate">Graduate</option>
              <option value="experienced">Experienced</option>
              <option value="unknown">Unknown</option>
            </select>

            <select
              aria-label="Filter by role family"
              value={state.roleFamily}
              onChange={(e) =>
                updateParams({ roleFamily: e.target.value, page: 1 })
              }
              className="h-8 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] text-[#171717]"
            >
              <option value="">All role families</option>
              {availableRoleFamilies.map((rf) => (
                <option key={rf} value={rf}>
                  {formatToken(rf)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by work mode"
              value={state.workMode}
              onChange={(e) =>
                updateParams({
                  workMode: e.target.value as WorkMode | "",
                  page: 1,
                })
              }
              className="h-8 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] text-[#171717]"
            >
              <option value="">All work modes</option>
              <option value="onsite">Onsite</option>
              <option value="hybrid">Hybrid</option>
              <option value="remote">Remote</option>
              <option value="unknown">Unknown</option>
            </select>

            <select
              aria-label="Filter by company"
              value={state.companyKey}
              onChange={(e) =>
                updateParams({ companyKey: e.target.value, page: 1 })
              }
              className="h-8 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] text-[#171717]"
            >
              <option value="">All companies</option>
              {overview.sources.map((s) => (
                <option key={s.companyKey} value={s.companyKey}>
                  {s.displayName}
                </option>
              ))}
            </select>

            <select
              aria-label="Sort discovered postings"
              value={state.sort}
              onChange={(e) =>
                updateParams({
                  sort: e.target.value as DiscoveryJobSort,
                  page: 1,
                })
              }
              className="h-8 rounded-md border border-[#E6E4DF] bg-white px-2 text-[12px] text-[#171717]"
            >
              <option value="published_desc">Newest published</option>
              <option value="published_asc">Oldest published</option>
              <option value="first_seen_desc">Recently seen</option>
              <option value="last_changed_desc">Recently changed</option>
              <option value="title_asc">Title A–Z</option>
            </select>

            {hasActiveFilters ? (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E6E4DF] bg-[#FAF9F7] px-2.5 text-[12px] font-medium text-[#5C5B57] hover:bg-[#F1EFEA] hover:text-[#171717]"
              >
                <X size={13} aria-hidden="true" />
                Clear
              </button>
            ) : null}
          </div>

          {/* Results */}
          {jobsQuery.isLoading ? (
            <div className="rounded-lg border border-[#E6E4DF] bg-white">
              <LoadingState label="Loading discovered postings…" />
            </div>
          ) : jobsQuery.error ? (
            <div className="rounded-lg border border-[#E6E4DF] bg-white">
              <ErrorState
                title="Could not load discovered postings"
                message={
                  jobsQuery.error instanceof ApiClientError
                    ? jobsQuery.error.message
                    : "Request failed."
                }
                onRetry={() => void jobsQuery.refetch()}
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
                    No matching discovered postings
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#5C5B57]">
                    Adjust or clear your filters to view other collected roles.
                  </p>
                </div>
              </div>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="rounded-md border border-[#E6E4DF] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#171717] hover:bg-[#FAF9F7]"
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-[#E6E4DF] bg-white">
              <div className="flex items-center justify-between border-b border-[#EFEDE8] px-4 py-2 text-[12px] text-[#5C5B57]">
                <span className="tabular-nums">
                  Showing {startIndex}–{endIndex} of {total}
                </span>
                {jobsQuery.isFetching ? (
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

              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[820px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[#EFEDE8] bg-[#FAF9F7] text-[11px] font-medium uppercase tracking-wide text-[#76746E]">
                      <th scope="col" className="px-4 py-2 font-medium">
                        Company
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Position
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Location
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Type
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Work mode
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Role family
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Published
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFEDE8]">
                    {items.map((item) => {
                      const isSelected = state.selectedId === item.id;
                      return (
                        <tr
                          key={item.id}
                          onClick={() => updateParams({ selected: item.id })}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? "bg-[#EFF6FF]/80"
                              : "hover:bg-[#FAF9F7]"
                          }`}
                        >
                          <td className="px-4 py-2.5 font-medium text-[#171717]">
                            {item.companyName}{tracking?.applied.includes(item.id)&&<span className="block text-xs text-emerald-700">Previously submitted</span>}
                          </td>
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateParams({ selected: item.id });
                              }}
                              className="text-left font-medium text-[#171717] hover:text-[#1D4ED8] hover:underline"
                            >
                              {item.originalTitle}<span className="block text-xs font-normal text-slate-500">{freshness(item.firstSeenAt,item.lastSeenAt)}</span>
                            </button>
                          </td>
                          <td className="px-4 py-2.5 text-[12px] text-[#5C5B57]">
                            <div>
                              {item.countries.length > 0
                                ? item.countries.map(formatMarket).join(", ")
                                : "Unknown"}
                            </div>
                            {item.cities.length > 0 ? (
                              <div className="text-[11px] text-[#76746E]">
                                {item.cities.join(", ")}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge
                              label={formatToken(item.employmentType)}
                              tone={
                                item.employmentType === "internship"
                                  ? "blue"
                                  : "neutral"
                              }
                              icon={<span className="sr-only">Type</span>}
                            />
                          </td>
                          <td className="px-4 py-2.5 text-[12px] text-[#5C5B57]">
                            {formatToken(item.workMode)}
                          </td>
                          <td className="px-4 py-2.5 text-[12px] text-[#5C5B57]">
                            {item.roleFamilies.map(formatToken).join(", ")}
                          </td>
                          <td className="px-4 py-2.5 tabular-nums text-[12px] text-[#5C5B57]">
                            {formatShortDate(item.publishedAt) ?? "Unknown"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile responsive card layout */}
              <ul className="divide-y divide-[#EFEDE8] md:hidden">
                {items.map((item) => (
                  <li key={item.id} className="p-3.5">
                    <button
                      type="button"
                      onClick={() => updateParams({ selected: item.id })}
                      className="w-full text-left"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[12px] font-medium text-[#5C5B57]">
                          {item.companyName}{tracking?.applied.includes(item.id)&&<span className="block text-xs text-emerald-700">Previously submitted</span>}
                        </span>
                        <span className="text-[11px] tabular-nums text-[#76746E]">
                          {formatShortDate(item.publishedAt) ?? "Unknown"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[13px] font-medium text-[#171717]">
                        {item.originalTitle}<span className="block text-xs font-normal text-slate-500">{freshness(item.firstSeenAt,item.lastSeenAt)}</span>
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5C5B57]">
                        <StatusBadge
                          label={formatToken(item.employmentType)}
                          tone={
                            item.employmentType === "internship"
                              ? "blue"
                              : "neutral"
                          }
                          icon={<span className="sr-only">Type</span>}
                        />
                        <span>
                          {item.countries.length > 0
                            ? item.countries.map(formatMarket).join(", ")
                            : "Unknown"}
                          {item.cities.length > 0
                            ? ` · ${item.cities.join(", ")}`
                            : ""}
                        </span>
                        <span>· {formatToken(item.workMode)}</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>

              {/* Pagination */}
              <div className="flex flex-col gap-2 border-t border-[#EFEDE8] bg-[#FAF9F7] px-4 py-2 text-[12px] text-[#5C5B57] sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <label htmlFor="disc-page-size" className="text-[#76746E]">
                    Rows per page
                  </label>
                  <select
                    id="disc-page-size"
                    value={state.pageSize}
                    onChange={(e) =>
                      updateParams({
                        pageSize: Number(e.target.value),
                        page: 1,
                      })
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
            <DiscoveryDetailsDrawer
              postingId={state.selectedId}
              onClose={() => updateParams({ selected: null })}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
