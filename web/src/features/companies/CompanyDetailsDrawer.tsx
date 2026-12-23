import { ArrowUpRight, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { ApiClientError } from "../../api/client";
import { useOpportunitiesQuery } from "../../api/queries";
import type { CompanySummary } from "../../api/types";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/ui/StateViews";
import {
  ApplicationStatusBadge,
  DecisionBadge,
  LifecycleBadge,
  StatusBadge,
} from "../../components/ui/StatusBadge";
import {
  formatDateTime,
  formatMarket,
  formatVerificationStatus,
} from "../../lib/format";
import { AlertCircle, CheckCircle2, HelpCircle } from "lucide-react";

interface CompanyDetailsDrawerProps {
  readonly company: CompanySummary;
  readonly onClose: () => void;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selectors =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selectors)).filter(
    (el) => el.offsetParent !== null,
  );
}

export function VerificationBadge({
  status,
}: {
  status: CompanySummary["verificationStatus"];
}) {
  if (status === "verified") {
    return (
      <StatusBadge
        label={formatVerificationStatus(status)}
        tone="green"
        icon={<CheckCircle2 size={12} strokeWidth={2} />}
      />
    );
  }
  if (status === "conflict") {
    return (
      <StatusBadge
        label={formatVerificationStatus(status)}
        tone="amber"
        icon={<AlertCircle size={12} strokeWidth={2} />}
      />
    );
  }
  return (
    <StatusBadge
      label={formatVerificationStatus(status)}
      tone="neutral"
      icon={<HelpCircle size={12} strokeWidth={2} />}
    />
  );
}

export function CompanyDetailsDrawer({
  company,
  onClose,
}: CompanyDetailsDrawerProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  const oppsQuery = useOpportunitiesQuery({
    companyId: company.id,
    page: 1,
    pageSize: 50,
    sort: "decision_asc",
  });

  useEffect(() => {
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeButtonRef.current?.focus();

    return () => {
      previouslyFocusedRef.current?.focus();
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusables = getFocusableElements(dialogRef.current);
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;

      if (event.shiftKey) {
        if (
          document.activeElement === first ||
          !dialogRef.current.contains(document.activeElement)
        ) {
          event.preventDefault();
          last.focus();
        }
      } else if (
        document.activeElement === last ||
        !dialogRef.current.contains(document.activeElement)
      ) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const errorMessage =
    oppsQuery.error instanceof ApiClientError
      ? oppsQuery.error.message
      : oppsQuery.error
        ? "Could not load associated opportunities."
        : null;

  const opportunities = oppsQuery.data?.data ?? [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-[#171717]/20"
        aria-hidden="true"
        onClick={onClose}
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="company-drawer-title"
        className="relative z-10 flex h-full w-full flex-col border-l border-[#E6E4DF] bg-white sm:w-[520px]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E6E4DF] px-5 py-4">
          <div className="min-w-0">
            <h2
              id="company-drawer-title"
              className="text-[17px] font-semibold leading-snug tracking-tight text-[#171717]"
            >
              {company.displayName}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <VerificationBadge status={company.verificationStatus} />
              <span className="text-[11px] tabular-nums text-[#76746E]">
                {company.opportunityCount}{" "}
                {company.opportunityCount === 1
                  ? "opportunity"
                  : "opportunities"}
              </span>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close company details"
            className="shrink-0 rounded-md border border-[#E6E4DF] bg-white p-1.5 text-[#5C5B57] hover:bg-[#FAF9F7] hover:text-[#171717]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="space-y-5 text-[13px]">
            <section aria-labelledby="company-meta-heading">
              <h3
                id="company-meta-heading"
                className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
              >
                Directory metadata
              </h3>
              <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 rounded-lg border border-[#EFEDE8] bg-[#FAF9F7] p-3.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <dt className="text-[11px] text-[#76746E]">
                    Official domain (inert text, not visited)
                  </dt>
                  <dd className="mt-0.5 text-[#171717]">
                    {company.officialDomain ?? "Not recorded"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#76746E]">
                    Normalized identity
                  </dt>
                  <dd className="mt-0.5 text-[12px] text-[#5C5B57]">
                    {company.normalizedName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#76746E]">Last updated</dt>
                  <dd className="mt-0.5 text-[12px] tabular-nums text-[#5C5B57]">
                    {formatDateTime(company.updatedAt)}
                  </dd>
                </div>
              </dl>
            </section>

            <section aria-labelledby="company-opps-heading">
              <h3
                id="company-opps-heading"
                className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
              >
                Associated opportunities
              </h3>
              {oppsQuery.isLoading ? (
                <LoadingState label="Loading opportunities…" />
              ) : errorMessage ? (
                <ErrorState
                  title="Could not load opportunities"
                  message={errorMessage}
                  onRetry={() => void oppsQuery.refetch()}
                />
              ) : opportunities.length === 0 ? (
                <EmptyState
                  title="No linked opportunities"
                  description="No opportunities are currently associated with this company."
                />
              ) : (
                <ul className="divide-y divide-[#EFEDE8] rounded-lg border border-[#E6E4DF]">
                  {opportunities.map((opp) => (
                    <li
                      key={opp.id}
                      className="space-y-1.5 px-3.5 py-2.5 hover:bg-[#FAF9F7]/70"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          to={`/opportunities?selected=${opp.id}`}
                          className="inline-flex items-center gap-1 font-medium text-[#171717] hover:text-[#1D4ED8] hover:underline"
                        >
                          <span>{opp.title ?? "Untitled role"}</span>
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </Link>
                        <span className="shrink-0 text-[11px] text-[#76746E]">
                          {formatMarket(opp.market)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#76746E]">
                        <span className="tabular-nums">{opp.requisition}</span>
                        <span>·</span>
                        <LifecycleBadge status={opp.lifecycleStatus} />
                        <DecisionBadge decision={opp.effectiveDecision} />
                        {opp.applicationId !== null && opp.applicationStatus ? (
                          <Link
                            to={`/applications?selected=${opp.applicationId}`}
                            className="inline-flex items-center"
                          >
                            <ApplicationStatusBadge
                              status={opp.applicationStatus}
                            />
                          </Link>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
