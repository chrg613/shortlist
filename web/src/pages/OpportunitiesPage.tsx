import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiClientError } from "../api/client";
import { queryKeys, useOpportunitiesQuery } from "../api/queries";
import type {
  EffectiveDecision,
  LifecycleStatus,
  OpportunityQueryParams,
  PpoType,
} from "../api/types";
import { PageHeader } from "../components/layout/PageHeader";
import { OpportunitiesTable } from "../features/opportunities/OpportunitiesTable";
import { OpportunityDetailsDrawer } from "../features/opportunities/OpportunityDetailsDrawer";
import { OpportunityFilters } from "../features/opportunities/OpportunityFilters";

const VALID_DECISIONS = new Set<EffectiveDecision>([
  "SHORTLIST",
  "REVIEW",
  "BLOCK",
  "DUPLICATE",
  "SKIP",
  "ALREADY_APPLIED",
  "UNEVALUATED",
]);
const VALID_LIFECYCLES = new Set<LifecycleStatus>(["active", "closed", "unknown"]);
const VALID_PPOS = new Set<PpoType>(["explicit", "unknown", "no"]);
const VALID_PAGE_SIZES = new Set<number>([10, 20, 50]);

function parsePositiveInt(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

function parseUrlState(searchParams: URLSearchParams): {
  search: string;
  market: string;
  decision: EffectiveDecision | "";
  lifecycleStatus: LifecycleStatus | "";
  ppo: PpoType | "";
  page: number;
  pageSize: number;
  selectedId: number | null;
} {
  const rawSearch = searchParams.get("search")?.trim() ?? "";
  const rawMarket = searchParams.get("market")?.trim().toUpperCase() ?? "";
  const market = rawMarket.length > 0 && rawMarket.length <= 16 ? rawMarket : "";

  const rawDecision = searchParams.get("decision") ?? "";
  const decision: EffectiveDecision | "" = VALID_DECISIONS.has(
    rawDecision as EffectiveDecision,
  )
    ? (rawDecision as EffectiveDecision)
    : "";

  const rawLifecycle = searchParams.get("lifecycleStatus") ?? "";
  const lifecycleStatus: LifecycleStatus | "" = VALID_LIFECYCLES.has(
    rawLifecycle as LifecycleStatus,
  )
    ? (rawLifecycle as LifecycleStatus)
    : "";

  const rawPpo = searchParams.get("ppo") ?? "";
  const ppo: PpoType | "" = VALID_PPOS.has(rawPpo as PpoType)
    ? (rawPpo as PpoType)
    : "";

  const page = parsePositiveInt(searchParams.get("page")) ?? 1;
  const rawPageSize = parsePositiveInt(searchParams.get("pageSize")) ?? 20;
  const pageSize = VALID_PAGE_SIZES.has(rawPageSize) ? rawPageSize : 20;

  const selectedId = parsePositiveInt(searchParams.get("selected"));

  return {
    search: rawSearch,
    market,
    decision,
    lifecycleStatus,
    ppo,
    page,
    pageSize,
    selectedId,
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function OpportunitiesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const state = useMemo(() => parseUrlState(searchParams), [searchParams]);
  const [searchDraft, setSearchDraft] = useState(state.search);
  const [focusedId, setFocusedId] = useState<number | null>(null);

  // Sync draft input when URL changes via browser back/forward or Clear filters.
  useEffect(() => {
    setSearchDraft(state.search);
  }, [state.search]);

  const updateParams = useCallback(
    (
      updates: Partial<{
        search: string;
        market: string;
        decision: EffectiveDecision | "";
        lifecycleStatus: LifecycleStatus | "";
        ppo: PpoType | "";
        page: number;
        pageSize: number;
        selected: number | null;
      }>,
      replace = false,
    ) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const applyString = (key: string, value: string | undefined) => {
            if (value === undefined) return;
            if (value.length === 0) next.delete(key);
            else next.set(key, value);
          };

          applyString("search", updates.search?.trim());
          applyString("market", updates.market);
          applyString("decision", updates.decision);
          applyString("lifecycleStatus", updates.lifecycleStatus);
          applyString("ppo", updates.ppo);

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

  // Debounce search updates (~300ms) and reset to page 1.
  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === state.search) return;

    const timer = window.setTimeout(() => {
      updateParams({ search: trimmed, page: 1 }, true);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [searchDraft, state.search, updateParams]);

  const queryParams = useMemo<OpportunityQueryParams>(
    () => ({
      page: state.page,
      pageSize: state.pageSize,
      sort: "decision_asc",
      ...(state.search ? { search: state.search } : {}),
      ...(state.market ? { market: state.market } : {}),
      ...(state.decision ? { decision: state.decision } : {}),
      ...(state.lifecycleStatus
        ? { lifecycleStatus: state.lifecycleStatus }
        : {}),
      ...(state.ppo ? { ppo: state.ppo } : {}),
    }),
    [
      state.page,
      state.pageSize,
      state.search,
      state.market,
      state.decision,
      state.lifecycleStatus,
      state.ppo,
    ],
  );

  const opportunitiesQuery = useOpportunitiesQuery(queryParams);
  const items = opportunitiesQuery.data?.data ?? [];
  const meta = opportunitiesQuery.data?.meta;

  const hasActiveFilters =
    state.search.length > 0 ||
    state.market.length > 0 ||
    state.decision.length > 0 ||
    state.lifecycleStatus.length > 0 ||
    state.ppo.length > 0;

  const handleClearFilters = useCallback(() => {
    setSearchDraft("");
    setFocusedId(null);
    updateParams({
      search: "",
      market: "",
      decision: "",
      lifecycleStatus: "",
      ppo: "",
      page: 1,
    });
  }, [updateParams]);

  const handleSelectOpportunity = useCallback(
    (id: number) => {
      setFocusedId(id);
      updateParams({ selected: id });
    },
    [updateParams],
  );

  const handleCloseDrawer = useCallback(() => {
    updateParams({ selected: null });
  }, [updateParams]);

  const handleRefresh = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.opportunities(queryParams),
    });
    if (state.selectedId !== null) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.opportunityDetail(state.selectedId),
      });
    }
  }, [queryClient, queryParams, state.selectedId]);

  // Keyboard shortcuts: / search, J/K row nav, Enter open, Escape close drawer.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (event.key === "Escape" && state.selectedId !== null) {
        event.preventDefault();
        handleCloseDrawer();
        return;
      }

      if (isEditableTarget(event.target)) {
        return;
      }

      if (event.key === "/") {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (state.selectedId !== null || items.length === 0) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === "j" || key === "k") {
        event.preventDefault();
        const currentIdx = items.findIndex((item) => item.id === focusedId);
        let nextIdx: number;
        if (currentIdx === -1) {
          nextIdx = key === "j" ? 0 : items.length - 1;
        } else if (key === "j") {
          nextIdx = Math.min(items.length - 1, currentIdx + 1);
        } else {
          nextIdx = Math.max(0, currentIdx - 1);
        }
        const nextItem = items[nextIdx];
        if (nextItem) {
          setFocusedId(nextItem.id);
          const rowEl = document.querySelector<HTMLElement>(
            `[data-opportunity-row="${nextItem.id}"]`,
          );
          rowEl?.scrollIntoView({ block: "nearest" });
        }
        return;
      }

      if (event.key === "Enter" && focusedId !== null) {
        event.preventDefault();
        handleSelectOpportunity(focusedId);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    state.selectedId,
    items,
    focusedId,
    handleCloseDrawer,
    handleSelectOpportunity,
  ]);

  const errorMessage =
    opportunitiesQuery.error instanceof ApiClientError
      ? opportunitiesQuery.error.message
      : opportunitiesQuery.error
        ? "Could not load opportunities from the local API."
        : null;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Opportunities"
        onRefresh={handleRefresh}
        isRefreshing={opportunitiesQuery.isFetching}
        lastUpdatedAt={
          opportunitiesQuery.dataUpdatedAt > 0
            ? opportunitiesQuery.dataUpdatedAt
            : null
        }
      />

      <OpportunityFilters
        searchInputRef={searchInputRef}
        searchValue={searchDraft}
        market={state.market}
        decision={state.decision}
        lifecycleStatus={state.lifecycleStatus}
        ppo={state.ppo}
        hasActiveFilters={hasActiveFilters}
        onSearchChange={setSearchDraft}
        onMarketChange={(market) => updateParams({ market, page: 1 })}
        onDecisionChange={(decision) => updateParams({ decision, page: 1 })}
        onLifecycleChange={(lifecycleStatus) =>
          updateParams({ lifecycleStatus, page: 1 })
        }
        onPpoChange={(ppo) => updateParams({ ppo, page: 1 })}
        onClearFilters={handleClearFilters}
      />

      <OpportunitiesTable
        items={opportunitiesQuery.data?.data}
        meta={meta}
        isLoading={opportunitiesQuery.isLoading}
        isFetching={opportunitiesQuery.isFetching}
        errorMessage={errorMessage}
        activeId={state.selectedId}
        focusedId={focusedId}
        hasActiveFilters={hasActiveFilters}
        pageSize={state.pageSize}
        onSelect={handleSelectOpportunity}
        onPageChange={(page) => updateParams({ page })}
        onPageSizeChange={(pageSize) => updateParams({ pageSize, page: 1 })}
        onClearFilters={handleClearFilters}
        onRetry={() => void opportunitiesQuery.refetch()}
      />

      {state.selectedId !== null ? (
        <OpportunityDetailsDrawer
          opportunityId={state.selectedId}
          onClose={handleCloseDrawer}
        />
      ) : null}
    </div>
  );
}
