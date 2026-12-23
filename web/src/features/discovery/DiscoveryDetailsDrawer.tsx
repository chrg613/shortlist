import {Prepare} from "../../pages/PreparePage";
import { AlertTriangle, ExternalLink, ShieldAlert, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { ApiClientError } from "../../api/client";
import { useDiscoveryJobDetailQuery } from "../../api/queries";
import { ErrorState, LoadingState } from "../../components/ui/StateViews";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { formatDateTime, formatMarket, formatShortDate } from "../../lib/format";

interface DiscoveryDetailsDrawerProps {
  readonly postingId: number;
  readonly onClose: () => void;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selectors =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selectors)).filter(
    (el) => el.offsetParent !== null,
  );
}

function formatLabel(token: string): string {
  return token.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function DiscoveryDetailsDrawer({
  postingId,
  onClose,
}: DiscoveryDetailsDrawerProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  const detailQuery = useDiscoveryJobDetailQuery(postingId);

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

  const detail = detailQuery.data;
  const errorMessage =
    detailQuery.error instanceof ApiClientError
      ? detailQuery.error.message
      : detailQuery.error
        ? "Could not load discovered posting details."
        : null;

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
        aria-labelledby="discovery-drawer-title"
        className="relative z-10 flex h-full w-full flex-col border-l border-[#E6E4DF] bg-white sm:w-[580px]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E6E4DF] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-[#5C5B57]">
              {detail?.company.displayName ?? "Discovered posting"}
            </p>
            <h2
              id="discovery-drawer-title"
              className="mt-0.5 text-[17px] font-semibold leading-snug tracking-tight text-[#171717]"
            >
              {detail?.originalTitle ?? "Posting details"}
            </h2>
            {detail ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge
                  label="Discovered · Not evaluated"
                  tone="neutral"
                  icon={<span className="h-1.5 w-1.5 rounded-full bg-[#76746E]" />}
                />
                <StatusBadge
                  label={formatLabel(detail.employmentType)}
                  tone={detail.employmentType === "internship" ? "blue" : "neutral"}
                  icon={<span className="sr-only">Type</span>}
                />
                {detail.careerStage !== "unknown" ? (
                  <StatusBadge
                    label={formatLabel(detail.careerStage)}
                    tone="neutral"
                    icon={<span className="sr-only">Stage</span>}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close discovered posting details"
            className="shrink-0 rounded-md border border-[#E6E4DF] bg-white p-1.5 text-[#5C5B57] hover:bg-[#FAF9F7] hover:text-[#171717]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {detailQuery.isLoading ? (
            <LoadingState label="Loading posting details…" />
          ) : errorMessage ? (
            <ErrorState
              title="Could not load posting"
              message={errorMessage}
              onRetry={() => void detailQuery.refetch()}
            />
          ) : detail ? (
            <div className="space-y-5 text-[13px]">
              <Prepare job={postingId}/>
              {/* External listing link (strictly validated) */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EFEDE8] bg-[#FAF9F7] px-3.5 py-2.5">
                {detail.safeExternalUrl ? (
                  <a
                    href={detail.safeExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#1D4ED8]"
                  >
                    <span>Open original listing</span>
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                ) : (
                  <div className="flex items-start gap-2 text-[12px] text-[#991B1B]">
                    <ShieldAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-medium">External link disabled</p>
                      <p className="break-all text-[11px] text-[#5C5B57]">
                        {detail.postingUrl ?? "No URL"} (
                        {detail.externalUrlBlockedReason ?? "unverified_url"})
                      </p>
                    </div>
                  </div>
                )}
                <span className="text-[11px] text-[#76746E]">
                  v{detail.latestVersion} · {detail.company.provider}/{detail.company.boardToken}
                </span>
              </div>

              {/* Location & employment */}
              <section aria-labelledby="disc-loc-heading">
                <h3
                  id="disc-loc-heading"
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                >
                  Location and employment
                </h3>
                <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 rounded-lg border border-[#EFEDE8] bg-[#FAF9F7] p-3.5 sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] text-[#76746E]">Source location</dt>
                    <dd className="mt-0.5 text-[#171717]">
                      {detail.originalLocationText ?? "Not specified"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">Normalized countries / cities</dt>
                    <dd className="mt-0.5 text-[#171717]">
                      {detail.countries.length > 0
                        ? `${detail.countries.map(formatMarket).join(", ")}${
                            detail.cities.length > 0
                              ? ` (${detail.cities.join(", ")})`
                              : ""
                          }`
                        : "Unknown"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">Work mode</dt>
                    <dd className="mt-0.5 text-[#171717]">
                      {formatLabel(detail.workMode)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">
                      Employment / Stage / Seniority
                    </dt>
                    <dd className="mt-0.5 text-[#171717]">
                      {formatLabel(detail.employmentType)} ·{" "}
                      {formatLabel(detail.careerStage)} ·{" "}
                      {formatLabel(detail.seniority)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">Published</dt>
                    <dd className="mt-0.5 text-[12px] tabular-nums text-[#5C5B57]">
                      {formatShortDate(detail.publishedAt) ?? "Not supplied"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">Source updated</dt>
                    <dd className="mt-0.5 text-[12px] tabular-nums text-[#5C5B57]">
                      {formatDateTime(detail.updatedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">First / Last observed</dt>
                    <dd className="mt-0.5 text-[12px] tabular-nums text-[#5C5B57]">
                      {formatShortDate(detail.firstSeenAt)} →{" "}
                      {formatShortDate(detail.lastSeenAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">External ID / Requisition</dt>
                    <dd className="mt-0.5 text-[12px] tabular-nums text-[#5C5B57]">
                      {detail.externalPostingId}
                      {detail.requisitionId ? ` · Req ${detail.requisitionId}` : ""}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Role family signals */}
              <section aria-labelledby="disc-roles-heading">
                <h3
                  id="disc-roles-heading"
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                >
                  Role-family signals (preliminary)
                </h3>
                <div className="space-y-2 rounded-lg border border-[#E6E4DF] p-3.5 text-[12px]">
                  <div className="flex flex-wrap gap-1.5">
                    {detail.roleFamilies.map((rf) => (
                      <span
                        key={rf}
                        className="rounded border border-[#E6E4DF] bg-[#FAF9F7] px-2 py-0.5 text-[11px] font-medium text-[#171717]"
                      >
                        {formatLabel(rf)}
                      </span>
                    ))}
                  </div>
                  {detail.roleFamilyEvidence.length > 0 ? (
                    <ul className="space-y-1 text-[11px] text-[#5C5B57]">
                      {detail.roleFamilyEvidence.map((ev) => (
                        <li key={ev.family}>
                          <span className="font-medium text-[#171717]">
                            {formatLabel(ev.family)}:
                          </span>{" "}
                          {[
                            ev.titleSignals.length > 0
                              ? `title(${ev.titleSignals.join(", ")})`
                              : null,
                            ev.departmentSignals.length > 0
                              ? `dept(${ev.departmentSignals.join(", ")})`
                              : null,
                            ev.descriptionSignals.length > 0
                              ? `desc(${ev.descriptionSignals.join(", ")})`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </section>

              {/* Warnings */}
              {detail.warnings.length > 0 ? (
                <section aria-labelledby="disc-warnings-heading">
                  <h3
                    id="disc-warnings-heading"
                    className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                  >
                    Classification warnings
                  </h3>
                  <ul className="space-y-1 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[12px] text-[#92400E]">
                    {detail.warnings.map((w) => (
                      <li key={w} className="flex items-start gap-2">
                        <AlertTriangle
                          size={13}
                          className="mt-0.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{formatLabel(w)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {/* Clean plain-text description */}
              <section aria-labelledby="disc-desc-heading">
                <h3
                  id="disc-desc-heading"
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                >
                  Cleaned description (untrusted plain text)
                </h3>
                <div className="rounded-lg border border-[#E6E4DF] bg-[#FAF9F7] p-3.5 text-[12px] leading-relaxed text-[#171717] whitespace-pre-line">
                  {detail.cleanDescription && detail.cleanDescription.length > 0
                    ? detail.cleanDescription
                    : "No description content available."}
                </div>
              </section>

              {/* Source metadata */}
              <section aria-labelledby="disc-source-heading">
                <h3
                  id="disc-source-heading"
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                >
                  Source provenance
                </h3>
                <div className="rounded-lg border border-[#EFEDE8] bg-[#FAF9F7] p-3.5 text-[12px] text-[#5C5B57]">
                  <p>
                    Domain: {detail.company.officialDomain} · Mapping reviewed:{" "}
                    {detail.company.mappingReviewedAt}
                  </p>
                  <p className="mt-1">{detail.company.mappingProvenance}</p>
                  <p className="mt-1 text-[11px] text-[#76746E]">
                    Retrieved at: {formatDateTime(detail.retrievedAt)}
                  </p>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
