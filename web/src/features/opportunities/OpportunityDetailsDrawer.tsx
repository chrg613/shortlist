import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  History,
  ShieldAlert,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiClientError } from "../../api/client";
import {
  useCreateApplicationMutation,
  useOpportunityDetailQuery,
  useOpportunityEvaluationsQuery,
  useOpportunitySnapshotsQuery,
} from "../../api/queries";
import {
  ErrorState,
  LoadingState,
} from "../../components/ui/StateViews";
import {
  ApplicationStatusBadge,
  DecisionBadge,
  LifecycleBadge,
} from "../../components/ui/StatusBadge";
import {
  diffSnapshots,
  formatCompensation,
  formatDateTime,
  formatMarket,
  formatPpo,
  formatQuestion,
  formatReason,
  formatRiskStatus,
  formatSourceStatus,
  formatVerificationStatus,
} from "../../lib/format";

interface OpportunityDetailsDrawerProps {
  readonly opportunityId: number;
  readonly onClose: () => void;
}

function getErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiClientError) {
    return error.message;
  }
  return "Unable to load data from the local API.";
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selectors =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selectors)).filter(
    (el) => el.offsetParent !== null,
  );
}

export function OpportunityDetailsDrawer({
  opportunityId,
  onClose,
}: OpportunityDetailsDrawerProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [expandedSnapId, setExpandedSnapId] = useState<number | null>(null);
  const [expandedEvalId, setExpandedEvalId] = useState<number | null>(null);
  const [recordFormOpen, setRecordFormOpen] = useState(false);
  const [submittedDateInput, setSubmittedDateInput] = useState("");
  const [recordNoteInput, setRecordNoteInput] = useState("");
  const [warningAcknowledged, setWarningAcknowledged] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [recordSuccess, setRecordSuccess] = useState<string | null>(null);

  const detailQuery = useOpportunityDetailQuery(opportunityId);
  const createAppMutation = useCreateApplicationMutation();
  const snapshotsQuery = useOpportunitySnapshotsQuery(
    opportunityId,
    historyExpanded,
  );
  const evaluationsQuery = useOpportunityEvaluationsQuery(
    opportunityId,
    historyExpanded,
  );

  // Reset lazy history expansion and form state when switching opportunities.
  useEffect(() => {
    setHistoryExpanded(false);
    setExpandedSnapId(null);
    setExpandedEvalId(null);
    setRecordFormOpen(false);
    setSubmittedDateInput("");
    setRecordNoteInput("");
    setWarningAcknowledged(false);
    setRecordError(null);
    setRecordSuccess(null);
  }, [opportunityId]);

  // Move focus into the drawer on mount and restore focus on close.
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

  // Focus containment inside the dialog.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !dialogRef.current) {
        return;
      }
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
  }, []);

  const detail = detailQuery.data;
  const payload = detail?.latestSnapshot?.payload ?? null;
  const latestEval = detail?.latestEvaluation ?? null;
  const detailError = getErrorMessage(detailQuery.error);

  const evidenceWithheld =
    detail !== undefined &&
    (detail.effectiveDecision === "BLOCK" ||
      detail.effectiveDecision === "DUPLICATE" ||
      detail.effectiveDecision === "ALREADY_APPLIED" ||
      (payload !== null && payload.source !== "official"));

  const matchedEntries = latestEval
    ? Object.entries(latestEval.matches).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      )
    : [];
  const gapTags = latestEval ? latestEval.gaps : [];

  const snapshots = snapshotsQuery.data ?? [];
  const evaluations = evaluationsQuery.data ?? [];
  const historicalEvaluations = evaluations.filter(
    (ev) => latestEval === null || ev.id !== latestEval.id,
  );

  const warningReasons: string[] = [];
  if (payload?.risk && payload.risk !== "none") {
    warningReasons.push(`risk flag (${payload.risk.replace("_", " ")})`);
  }
  if (payload?.source && payload.source !== "official") {
    warningReasons.push(`non-official source (${payload.source})`);
  }
  if (detail?.opportunity.lifecycleStatus === "closed") {
    warningReasons.push("closed lifecycle status");
  }
  const requiresWarningAck = warningReasons.length > 0;

  const handleRecordSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!detail || createAppMutation.isPending) return;
    setRecordError(null);
    setRecordSuccess(null);

    if (requiresWarningAck && !warningAcknowledged) {
      setRecordError(
        "Confirm that you are recording a historical application despite the warnings above.",
      );
      return;
    }

    const trimmedDate = submittedDateInput.trim();
    const submittedAt = trimmedDate.length > 0 ? trimmedDate : null;
    const trimmedNote = recordNoteInput.trim();

    createAppMutation.mutate(
      {
        opportunityId: detail.opportunity.id,
        status: "submitted",
        submittedAt,
        note: trimmedNote.length > 0 ? trimmedNote : null,
      },
      {
        onSuccess: () => {
          setRecordSuccess("Application recorded locally.");
          setRecordFormOpen(false);
          setSubmittedDateInput("");
          setRecordNoteInput("");
          setWarningAcknowledged(false);
        },
        onError: (err) => {
          if (
            err instanceof ApiClientError &&
            err.code === "DUPLICATE_APPLICATION"
          ) {
            setRecordError(
              "An application record already exists for this opportunity.",
            );
            void detailQuery.refetch();
            return;
          }
          setRecordError(
            getErrorMessage(err) ?? "Could not record application.",
          );
        },
      },
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#171717]/20"
        aria-hidden="true"
        onClick={onClose}
      />

      {/* Drawer panel */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="opportunity-drawer-title"
        className="relative z-10 flex h-full w-full flex-col border-l border-[#E6E4DF] bg-white sm:w-[540px]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E6E4DF] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-[#5C5B57]">
              {detail?.company.displayName ?? "Opportunity"}
            </p>
            <h2
              id="opportunity-drawer-title"
              className="mt-0.5 text-[17px] font-semibold leading-snug tracking-tight text-[#171717]"
            >
              {payload?.title ?? "Opportunity details"}
            </h2>
            {detail ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <DecisionBadge decision={detail.effectiveDecision} />
                <LifecycleBadge status={detail.opportunity.lifecycleStatus} />
                {detail.application ? (
                  <ApplicationStatusBadge status={detail.application.status} />
                ) : null}
              </div>
            ) : null}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close opportunity details"
            className="shrink-0 rounded-md border border-[#E6E4DF] bg-white p-1.5 text-[#5C5B57] hover:bg-[#FAF9F7] hover:text-[#171717]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {detailQuery.isLoading ? (
            <LoadingState label="Loading opportunity details…" />
          ) : detailError ? (
            <ErrorState
              title="Could not load opportunity"
              message={detailError}
              onRetry={() => void detailQuery.refetch()}
            />
          ) : detail ? (
            <div className="space-y-5 text-[13px]">
              {/* 1. Opportunity details */}
              <section aria-labelledby="drawer-section-details">
                <h3
                  id="drawer-section-details"
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                >
                  Opportunity details
                </h3>
                <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 rounded-lg border border-[#EFEDE8] bg-[#FAF9F7] p-3.5 sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] text-[#76746E]">Requisition</dt>
                    <dd className="mt-0.5 tabular-nums text-[#171717]">
                      {detail.opportunity.requisition}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">Market</dt>
                    <dd className="mt-0.5 text-[#171717]">
                      {formatMarket(payload?.market ?? null)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">Compensation</dt>
                    <dd className="mt-0.5 tabular-nums text-[#171717]">
                      {formatCompensation(
                        payload?.pay ?? null,
                        payload?.amount_inr ?? null,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">
                      Internship year
                    </dt>
                    <dd className="mt-0.5 tabular-nums text-[#171717]">
                      {payload?.year === null || payload?.year === undefined
                        ? "Unknown"
                        : payload.year}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">
                      Eligible graduation years
                    </dt>
                    <dd className="mt-0.5 tabular-nums text-[#171717]">
                      {payload?.grad_years === null ||
                      payload?.grad_years === undefined
                        ? "Unrestricted"
                        : payload.grad_years.length === 0
                          ? "None listed"
                          : [...payload.grad_years]
                              .sort((a, b) => a - b)
                              .join(", ")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">PPO status</dt>
                    <dd className="mt-0.5 text-[#171717]">
                      {formatPpo(payload?.ppo ?? null)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] text-[#76746E]">
                      Source reference (inert text, not visited)
                    </dt>
                    <dd className="mt-0.5 break-all text-[12px] text-[#5C5B57]">
                      {detail.opportunity.sourceUrl ?? "No source URL recorded"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">First seen</dt>
                    <dd className="mt-0.5 text-[12px] tabular-nums text-[#5C5B57]">
                      {formatDateTime(detail.opportunity.firstSeenAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">Last seen</dt>
                    <dd className="mt-0.5 text-[12px] tabular-nums text-[#5C5B57]">
                      {formatDateTime(detail.opportunity.lastSeenAt)}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* 2. Local application record */}
              <section aria-labelledby="drawer-section-application">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3
                    id="drawer-section-application"
                    className="text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                  >
                    Application record
                  </h3>
                  {detail.application ? (
                    <Link
                      to={`/applications?selected=${detail.application.id}`}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E6E4DF] bg-white px-2.5 py-1 text-[12px] font-medium text-[#1D4ED8] hover:bg-[#EFF6FF]"
                    >
                      <span>View application</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </Link>
                  ) : !recordFormOpen ? (
                    <button
                      type="button"
                      onClick={() => {
                        setRecordError(null);
                        setRecordSuccess(null);
                        setRecordFormOpen(true);
                      }}
                      className="rounded-md border border-[#E6E4DF] bg-white px-2.5 py-1 text-[12px] font-medium text-[#171717] hover:bg-[#FAF9F7]"
                    >
                      Record application
                    </button>
                  ) : null}
                </div>

                {recordSuccess ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mb-2 flex items-center gap-2 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[12px] text-[#166534]"
                  >
                    <CheckCircle2
                      size={14}
                      className="shrink-0"
                      aria-hidden="true"
                    />
                    <span>{recordSuccess}</span>
                  </div>
                ) : null}

                {detail.application ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EFEDE8] bg-[#FAF9F7] px-3.5 py-2.5 text-[12px]">
                    <span className="text-[#5C5B57]">
                      Existing local record found for this opportunity.
                    </span>
                    <ApplicationStatusBadge status={detail.application.status} />
                  </div>
                ) : recordFormOpen ? (
                  <form
                    onSubmit={handleRecordSubmit}
                    className="space-y-3 rounded-lg border border-[#E6E4DF] bg-[#FAF9F7] p-3.5 text-[12px]"
                  >
                    <p className="text-[#171717]">
                      This records an application you have already submitted.
                      Nothing will be sent to the employer.
                    </p>

                    <dl className="grid grid-cols-1 gap-2 rounded-md border border-[#EFEDE8] bg-white p-2.5 sm:grid-cols-2">
                      <div>
                        <dt className="text-[10px] uppercase tracking-wide text-[#76746E]">
                          Company
                        </dt>
                        <dd className="font-medium text-[#171717]">
                          {detail.company.displayName}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] uppercase tracking-wide text-[#76746E]">
                          Requisition
                        </dt>
                        <dd className="tabular-nums text-[#171717]">
                          {detail.opportunity.requisition}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-[10px] uppercase tracking-wide text-[#76746E]">
                          Position
                        </dt>
                        <dd className="text-[#171717]">
                          {payload?.title ?? "Untitled role"}
                        </dd>
                      </div>
                    </dl>

                    {requiresWarningAck ? (
                      <div className="space-y-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] p-2.5 text-[#78350F]">
                        <p className="flex items-start gap-1.5 font-medium">
                          <AlertTriangle
                            size={14}
                            className="mt-0.5 shrink-0 text-[#B45309]"
                            aria-hidden="true"
                          />
                          <span>
                            This role is not recommended for applying due to:{" "}
                            {warningReasons.join(", ")}. Only record it if you
                            already submitted historically.
                          </span>
                        </p>
                        <label className="flex items-start gap-2 text-[12px]">
                          <input
                            type="checkbox"
                            checked={warningAcknowledged}
                            onChange={(e) =>
                              setWarningAcknowledged(e.target.checked)
                            }
                            disabled={createAppMutation.isPending}
                            className="mt-0.5"
                          />
                          <span>
                            I understand and want to keep a historical local
                            record only.
                          </span>
                        </label>
                      </div>
                    ) : null}

                    <div>
                      <label
                        htmlFor="record-submitted-date"
                        className="block text-[11px] font-medium text-[#5C5B57]"
                      >
                        Actual submission date (optional)
                      </label>
                      <input
                        id="record-submitted-date"
                        type="date"
                        value={submittedDateInput}
                        onChange={(e) => setSubmittedDateInput(e.target.value)}
                        disabled={createAppMutation.isPending}
                        className="mt-1 h-8 w-full rounded-md border border-[#E6E4DF] bg-white px-2.5 text-[12px] text-[#171717]"
                      />
                      <p className="mt-0.5 text-[11px] text-[#76746E]">
                        Leave blank if the exact submission date is unknown.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="record-note"
                        className="block text-[11px] font-medium text-[#5C5B57]"
                      >
                        Non-sensitive note (optional)
                      </label>
                      <textarea
                        id="record-note"
                        rows={2}
                        maxLength={500}
                        value={recordNoteInput}
                        onChange={(e) => setRecordNoteInput(e.target.value)}
                        disabled={createAppMutation.isPending}
                        placeholder="e.g. Submitted via official careers portal"
                        className="mt-1 w-full rounded-md border border-[#E6E4DF] bg-white px-2.5 py-1.5 text-[12px] text-[#171717] placeholder:text-[#76746E]"
                      />
                    </div>

                    {recordError ? (
                      <p
                        role="alert"
                        className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-[12px] text-[#991B1B]"
                      >
                        {recordError}
                      </p>
                    ) : null}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={
                          createAppMutation.isPending ||
                          (requiresWarningAck && !warningAcknowledged)
                        }
                        className="rounded-md bg-[#2563EB] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {createAppMutation.isPending
                          ? "Recording…"
                          : "Confirm local record"}
                      </button>
                      <button
                        type="button"
                        disabled={createAppMutation.isPending}
                        onClick={() => {
                          setRecordFormOpen(false);
                          setRecordError(null);
                        }}
                        className="rounded-md border border-[#E6E4DF] bg-white px-3 py-1.5 text-[12px] font-medium text-[#5C5B57] hover:bg-[#F1EFEA]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <p className="text-[12px] text-[#5C5B57]">
                    No local application recorded yet.
                  </p>
                )}
              </section>

              {/* 3. Decision explanation */}
              <section aria-labelledby="drawer-section-decision">
                <h3
                  id="drawer-section-decision"
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                >
                  Decision explanation
                </h3>
                <div className="space-y-3 rounded-lg border border-[#E6E4DF] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <DecisionBadge decision={detail.effectiveDecision} />
                    {latestEval ? (
                      <span className="text-[11px] tabular-nums text-[#76746E]">
                        Policy {latestEval.policyVersion} ·{" "}
                        {formatDateTime(latestEval.evaluatedAt)}
                      </span>
                    ) : null}
                  </div>

                  {!latestEval ? (
                    <p className="text-[12px] text-[#5C5B57]">
                      This snapshot has not been evaluated yet. Run triage to
                      generate a decision for the latest version.
                    </p>
                  ) : (
                    <>
                      {latestEval.reasons.length > 0 ? (
                        <div>
                          <p className="text-[11px] font-medium text-[#76746E]">
                            Reasons
                          </p>
                          <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] text-[#171717]">
                            {latestEval.reasons.map((reason) => (
                              <li key={reason}>{formatReason(reason)}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      {latestEval.questions.length > 0 ? (
                        <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2">
                          <p className="text-[11px] font-medium text-[#92400E]">
                            Outstanding questions
                          </p>
                          <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] text-[#78350F]">
                            {latestEval.questions.map((question) => (
                              <li key={question}>{formatQuestion(question)}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      {detail.application &&
                      detail.effectiveDecision === "ALREADY_APPLIED" &&
                      latestEval.decision !== "ALREADY_APPLIED" ? (
                        <p className="text-[12px] text-[#166534]">
                          Effective decision is Already Applied because a local
                          application record exists (status:{" "}
                          {detail.application.status}).
                        </p>
                      ) : null}
                    </>
                  )}
                </div>
              </section>

              {/* 3. Matching evidence */}
              <section aria-labelledby="drawer-section-evidence">
                <h3
                  id="drawer-section-evidence"
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                >
                  Matching evidence
                </h3>
                <div className="rounded-lg border border-[#E6E4DF] p-3.5">
                  {evidenceWithheld ? (
                    <p className="text-[12px] text-[#5C5B57]">
                      Matching evidence is withheld for blocked, duplicate,
                      already-applied, or non-official source records.
                    </p>
                  ) : !latestEval ? (
                    <p className="text-[12px] text-[#5C5B57]">
                      No evaluation is available for the current snapshot yet.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-[12px] text-[#5C5B57]">
                        {matchedEntries.length} matched{" "}
                        {matchedEntries.length === 1 ? "skill" : "skills"} ·{" "}
                        {gapTags.length} missing{" "}
                        {gapTags.length === 1 ? "skill" : "skills"} (exact
                        normalized tag match).
                      </p>

                      {matchedEntries.length > 0 ? (
                        <ul className="space-y-1.5">
                          {matchedEntries.map(([skill, refIds]) => (
                            <li
                              key={skill}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#EFEDE8] bg-[#FAF9F7] px-2.5 py-1.5 text-[12px]"
                            >
                              <span className="font-medium text-[#171717]">
                                {skill}
                              </span>
                              <span className="text-[11px] text-[#5C5B57]">
                                Profile evidence ref:{" "}
                                <span className="tabular-nums font-medium text-[#171717]">
                                  {refIds.join(", ")}
                                </span>
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}

                      {gapTags.length > 0 ? (
                        <div>
                          <p className="text-[11px] font-medium text-[#76746E]">
                            Missing desirable tags
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {gapTags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded border border-[#E6E4DF] bg-[#FAF9F7] px-2 py-0.5 text-[11px] text-[#5C5B57]"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      <p className="text-[11px] text-[#76746E]">
                        Private profile evidence descriptions are not exposed by
                        the local API; IDs reference your normalized profile.
                      </p>
                    </div>
                  )}
                </div>
              </section>

              {/* 4. Source and risk */}
              <section aria-labelledby="drawer-section-risk">
                <h3
                  id="drawer-section-risk"
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                >
                  Source and risk
                </h3>
                <div className="space-y-2.5 rounded-lg border border-[#E6E4DF] p-3.5 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#5C5B57]">Posting source input</span>
                    <span className="font-medium text-[#171717]">
                      {formatSourceStatus(payload?.source ?? null)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#5C5B57]">
                      Employer verification
                    </span>
                    <span className="font-medium text-[#171717]">
                      {formatVerificationStatus(
                        detail.company.verificationStatus,
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#5C5B57]">Risk flag</span>
                    <span
                      className={`font-medium ${
                        payload?.risk && payload.risk !== "none"
                          ? "text-[#991B1B]"
                          : "text-[#171717]"
                      }`}
                    >
                      {formatRiskStatus(payload?.risk ?? null)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#5C5B57]">Availability</span>
                    <LifecycleBadge
                      status={detail.opportunity.lifecycleStatus}
                    />
                  </div>

                  {payload?.risk && payload.risk !== "none" ? (
                    <div className="flex items-start gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[#991B1B]">
                      <ShieldAlert
                        size={14}
                        className="mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        This record is blocked due to a {payload.risk.replace("_", " ")}{" "}
                        flag. Do not share sensitive documents or pay fees.
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 rounded-md border border-[#EFEDE8] bg-[#FAF9F7] px-3 py-2 text-[#5C5B57]">
                      <AlertTriangle
                        size={14}
                        className="mt-0.5 shrink-0 text-[#76746E]"
                        aria-hidden="true"
                      />
                      <span>
                        An asserted official source is an input claim, not an
                        independent verification. A clean risk flag does not
                        guarantee legitimacy.
                      </span>
                    </div>
                  )}
                </div>
              </section>

              {/* 5. History (lazy-loaded) */}
              <section aria-labelledby="drawer-section-history">
                <button
                  type="button"
                  id="drawer-section-history"
                  aria-expanded={historyExpanded}
                  onClick={() => setHistoryExpanded((prev) => !prev)}
                  className="flex w-full items-center justify-between rounded-lg border border-[#E6E4DF] bg-[#FAF9F7] px-3.5 py-2.5 text-left text-[12px] font-medium text-[#171717] hover:bg-[#F1EFEA]"
                >
                  <span className="inline-flex items-center gap-2">
                    <History size={14} className="text-[#5C5B57]" aria-hidden="true" />
                    <span>Snapshots and evaluation history</span>
                    {detail.latestSnapshot ? (
                      <span className="text-[11px] font-normal text-[#76746E]">
                        (v{detail.latestSnapshot.version})
                      </span>
                    ) : null}
                  </span>
                  {historyExpanded ? (
                    <ChevronDown size={15} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={15} aria-hidden="true" />
                  )}
                </button>

                {historyExpanded ? (
                  <div className="mt-2.5 space-y-4 rounded-lg border border-[#E6E4DF] p-3.5">
                    {/* Snapshots */}
                    <div>
                      <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]">
                        Snapshot versions
                      </h4>
                      {snapshotsQuery.isLoading ? (
                        <LoadingState label="Loading snapshots…" />
                      ) : snapshotsQuery.error ? (
                        <ErrorState
                          title="Could not load snapshots"
                          message={
                            getErrorMessage(snapshotsQuery.error) ??
                            "Request failed."
                          }
                          onRetry={() => void snapshotsQuery.refetch()}
                        />
                      ) : snapshots.length === 0 ? (
                        <p className="text-[12px] text-[#5C5B57]">
                          No snapshots recorded.
                        </p>
                      ) : (
                        <ul className="space-y-1.5">
                          {snapshots.map((snap, idx) => {
                            const previousSnap = snapshots[idx + 1] ?? null;
                            const diffs = previousSnap
                              ? diffSnapshots(snap.payload, previousSnap.payload)
                              : [];
                            const isOpen = expandedSnapId === snap.id;
                            return (
                              <li
                                key={snap.id}
                                className="rounded-md border border-[#EFEDE8] bg-[#FAF9F7]"
                              >
                                <button
                                  type="button"
                                  aria-expanded={isOpen}
                                  onClick={() =>
                                    setExpandedSnapId(isOpen ? null : snap.id)
                                  }
                                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px]"
                                >
                                  <span className="font-medium tabular-nums text-[#171717]">
                                    Version {snap.version}
                                    {idx === 0 ? (
                                      <span className="ml-1.5 text-[11px] font-normal text-[#1D4ED8]">
                                        Current
                                      </span>
                                    ) : null}
                                  </span>
                                  <span className="text-[11px] tabular-nums text-[#76746E]">
                                    {formatDateTime(snap.capturedAt)}
                                  </span>
                                </button>
                                {isOpen ? (
                                  <div className="border-t border-[#EFEDE8] bg-white px-3 py-2 text-[12px]">
                                    <p className="mb-1.5 text-[11px] tabular-nums text-[#76746E]">
                                      Hash: {snap.contentHash.slice(0, 12)}…
                                    </p>
                                    {previousSnap ? (
                                      diffs.length > 0 ? (
                                        <ul className="space-y-1">
                                          {diffs.map((diff) => (
                                            <li
                                              key={diff.label}
                                              className="text-[#171717]"
                                            >
                                              <span className="font-medium">
                                                {diff.label}:
                                              </span>{" "}
                                              <span className="text-[#76746E] line-through">
                                                {diff.previousValue}
                                              </span>{" "}
                                              → {diff.currentValue}
                                            </li>
                                          ))}
                                        </ul>
                                      ) : (
                                        <p className="text-[#5C5B57]">
                                          No user-facing field changes from v
                                          {previousSnap.version}.
                                        </p>
                                      )
                                    ) : (
                                      <p className="text-[#5C5B57]">
                                        Initial captured snapshot ({snap.payload.title},{" "}
                                        {formatCompensation(
                                          snap.payload.pay,
                                          snap.payload.amount_inr,
                                        )}
                                        ).
                                      </p>
                                    )}
                                  </div>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    {/* Historical evaluations */}
                    <div>
                      <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]">
                        Historical evaluations
                      </h4>
                      {evaluationsQuery.isLoading ? (
                        <LoadingState label="Loading evaluation history…" />
                      ) : evaluationsQuery.error ? (
                        <ErrorState
                          title="Could not load evaluations"
                          message={
                            getErrorMessage(evaluationsQuery.error) ??
                            "Request failed."
                          }
                          onRetry={() => void evaluationsQuery.refetch()}
                        />
                      ) : historicalEvaluations.length === 0 ? (
                        <p className="text-[12px] text-[#5C5B57]">
                          No earlier evaluations recorded beyond the current
                          decision above.
                        </p>
                      ) : (
                        <ul className="space-y-1.5">
                          {historicalEvaluations.map((ev) => {
                            const isOpen = expandedEvalId === ev.id;
                            return (
                              <li
                                key={ev.id}
                                className="rounded-md border border-[#EFEDE8] bg-[#FAF9F7]"
                              >
                                <button
                                  type="button"
                                  aria-expanded={isOpen}
                                  onClick={() =>
                                    setExpandedEvalId(isOpen ? null : ev.id)
                                  }
                                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px]"
                                >
                                  <span className="inline-flex items-center gap-2">
                                    <DecisionBadge decision={ev.decision} />
                                    <span className="text-[11px] tabular-nums text-[#5C5B57]">
                                      Snapshot v{ev.snapshotVersion}
                                    </span>
                                  </span>
                                  <span className="text-[11px] tabular-nums text-[#76746E]">
                                    {formatDateTime(ev.evaluatedAt)}
                                  </span>
                                </button>
                                {isOpen ? (
                                  <div className="space-y-1 border-t border-[#EFEDE8] bg-white px-3 py-2 text-[12px] text-[#5C5B57]">
                                    <p>
                                      Policy:{" "}
                                      <span className="text-[#171717]">
                                        {ev.policyVersion}
                                      </span>
                                      {ev.isCurrentSnapshot
                                        ? " · Prior evaluation on current snapshot"
                                        : " · Historical snapshot"}
                                    </p>
                                    {ev.reasons.length > 0 ? (
                                      <ul className="list-disc space-y-0.5 pl-4 text-[#171717]">
                                        {ev.reasons.map((r) => (
                                          <li key={r}>{formatReason(r)}</li>
                                        ))}
                                      </ul>
                                    ) : null}
                                  </div>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                ) : null}
              </section>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
