import { countries } from "../../../../src/profile/countries";
import { Search, X } from "lucide-react";
import type { RefObject } from "react";
import type {
  EffectiveDecision,
  LifecycleStatus,
  PpoType,
} from "../../api/types";

interface OpportunityFiltersProps {
  readonly searchInputRef: RefObject<HTMLInputElement | null>;
  readonly searchValue: string;
  readonly market: string;
  readonly decision: EffectiveDecision | "";
  readonly lifecycleStatus: LifecycleStatus | "";
  readonly ppo: PpoType | "";
  readonly hasActiveFilters: boolean;
  readonly onSearchChange: (value: string) => void;
  readonly onMarketChange: (value: string) => void;
  readonly onDecisionChange: (value: EffectiveDecision | "") => void;
  readonly onLifecycleChange: (value: LifecycleStatus | "") => void;
  readonly onPpoChange: (value: PpoType | "") => void;
  readonly onClearFilters: () => void;
}

const SELECT_CLASS =
  "h-8 rounded-md border border-[#E6E4DF] bg-white px-2.5 text-[12px] text-[#171717] hover:border-[#D4D1CA]";

export function OpportunityFilters({
  searchInputRef,
  searchValue,
  market,
  decision,
  lifecycleStatus,
  ppo,
  hasActiveFilters,
  onSearchChange,
  onMarketChange,
  onDecisionChange,
  onLifecycleChange,
  onPpoChange,
  onClearFilters,
}: OpportunityFiltersProps) {
  return (
    <div
      role="search"
      aria-label="Filter opportunities"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E6E4DF] bg-white p-2.5"
    >
      <div className="relative min-w-[200px] flex-1">
        <Search
          size={14}
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#76746E]"
          aria-hidden="true"
        />
        <input
          ref={searchInputRef}
          type="search"
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search employer or role…"
          aria-label="Search by employer or role (press slash to focus)"
          className="h-8 w-full rounded-md border border-[#E6E4DF] bg-[#FAF9F7] pl-8 pr-3 text-[12px] text-[#171717] placeholder:text-[#76746E] focus:bg-white"
        />
      </div>

      <select
        aria-label="Filter by market"
        value={market}
        onChange={(e) => onMarketChange(e.target.value)}
        className={SELECT_CLASS}
      >
        <option value="">All markets</option>
        {countries.map(c => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
      </select>

      <select
        aria-label="Filter by decision"
        value={decision}
        onChange={(e) =>
          onDecisionChange(e.target.value as EffectiveDecision | "")
        }
        className={SELECT_CLASS}
      >
        <option value="">All decisions</option>
        <option value="SHORTLIST">Shortlisted</option>
        <option value="REVIEW">Review</option>
        <option value="ALREADY_APPLIED">Already applied</option>
        <option value="SKIP">Skipped</option>
        <option value="BLOCK">Blocked</option>
        <option value="DUPLICATE">Duplicate</option>
        <option value="UNEVALUATED">Unevaluated</option>
      </select>

      <select
        aria-label="Filter by availability"
        value={lifecycleStatus}
        onChange={(e) =>
          onLifecycleChange(e.target.value as LifecycleStatus | "")
        }
        className={SELECT_CLASS}
      >
        <option value="">All availability</option>
        <option value="active">Active</option>
        <option value="unknown">Status unknown</option>
        <option value="closed">Closed</option>
      </select>

      <select
        aria-label="Filter by PPO"
        value={ppo}
        onChange={(e) => onPpoChange(e.target.value as PpoType | "")}
        className={SELECT_CLASS}
      >
        <option value="">All PPO</option>
        <option value="explicit">Possible (explicit)</option>
        <option value="unknown">Unknown</option>
        <option value="no">Not offered</option>
      </select>

      {hasActiveFilters ? (
        <button
          type="button"
          onClick={onClearFilters}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E6E4DF] bg-[#FAF9F7] px-2.5 text-[12px] font-medium text-[#5C5B57] hover:bg-[#F1EFEA] hover:text-[#171717]"
        >
          <X size={13} aria-hidden="true" />
          Clear filters
        </button>
      ) : null}
    </div>
  );
}
