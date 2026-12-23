import { ArrowUpRight, CheckCircle2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiClientError } from "../../api/client";
import {
  useApplicationDetailQuery,
  useCreateApplicationEventMutation,
} from "../../api/queries";
import type { ApplicationStatus } from "../../api/types";
import { ErrorState, LoadingState } from "../../components/ui/StateViews";
import { ApplicationStatusBadge } from "../../components/ui/StatusBadge";
import {
  formatApplicationStatus,
  formatDateTime,
  formatShortDate,
} from "../../lib/format";

interface ApplicationDetailsDrawerProps {
  readonly applicationId: number;
  readonly onClose: () => void;
}

function getErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiClientError) {
    return error.message;
  }
  return "Unable to reach the local Shortlist API.";
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selectors =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selectors)).filter(
    (el) => el.offsetParent !== null,
  );
}

function normalizeOccurredAtInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  // datetime-local gives "YYYY-MM-DDTHH:mm"; convert to ISO-8601 UTC string.
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

export function ApplicationDetailsDrawer({
  applicationId,
  onClose,
}: ApplicationDetailsDrawerProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  const detailQuery = useApplicationDetailQuery(applicationId);
  const eventMutation = useCreateApplicationEventMutation(applicationId);

  const [formOpen, setFormOpen] = useState(false);
  const [nextStatus, setNextStatus] = useState<ApplicationStatus | "">("");
  const [occurredAtInput, setOccurredAtInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const detail = detailQuery.data;

  // Reset form state when switching applications.
  useEffect(() => {
    setFormOpen(false);
    setNextStatus("");
    setOccurredAtInput("");
    setNoteInput("");
    setFormError(null);
    setSuccessMessage(null);
  }, [applicationId]);

  // Default next status to the first backend-allowed transition when opened.
  useEffect(() => {
    if (!formOpen || !detail) return;
    if (
      nextStatus === "" ||
      !detail.allowedNextStatuses.includes(nextStatus)
    ) {
      setNextStatus(detail.allowedNextStatuses[0] ?? "");
    }
  }, [formOpen, detail, nextStatus]);

  // Focus management: enter drawer, contain Tab, close on Escape, restore focus.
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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!detail || eventMutation.isPending) return;
    setFormError(null);
    setSuccessMessage(null);

    if (!nextStatus) {
      setFormError("Select a valid next status.");
      return;
    }

    let isoOccurredAt: string | undefined;
    if (occurredAtInput.trim().length > 0) {
      const normalized = normalizeOccurredAtInput(occurredAtInput);
      if (!normalized) {
        setFormError("Enter a valid date and time.");
        return;
      }
      isoOccurredAt = normalized;
    }

    const trimmedNote = noteInput.trim();

    eventMutation.mutate(
      {
        status: nextStatus,
        ...(isoOccurredAt ? { occurredAt: isoOccurredAt } : {}),
        note: trimmedNote.length > 0 ? trimmedNote : null,
      },
      {
        onSuccess: (result) => {
          setSuccessMessage(
            `Status updated to ${formatApplicationStatus(result.application.status)}.`,
          );
          setOccurredAtInput("");
          setNoteInput("");
          setNextStatus("");
          setFormOpen(false);
        },
        onError: (err) => {
          // Preserve form data on failure so user can correct and retry.
          setFormError(getErrorMessage(err) ?? "Could not update status.");
        },
      },
    );
  };

  const submittedLabel = detail ? formatShortDate(detail.submittedAt) : null;
  const sortedEvents = detail
    ? [...detail.events].sort((a, b) => {
        if (a.occurredAt < b.occurredAt) return -1;
        if (a.occurredAt > b.occurredAt) return 1;
        return a.id - b.id;
      })
    : [];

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
        aria-labelledby="application-drawer-title"
        className="relative z-10 flex h-full w-full flex-col border-l border-[#E6E4DF] bg-white sm:w-[520px]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E6E4DF] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-[#5C5B57]">
              {detail?.employer ?? "Application"}
            </p>
            <h2
              id="application-drawer-title"
              className="mt-0.5 text-[17px] font-semibold leading-snug tracking-tight text-[#171717]"
            >
              {detail?.jobTitle ?? "Application details"}
            </h2>
            {detail ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <ApplicationStatusBadge status={detail.status} />
                <span className="text-[11px] tabular-nums text-[#76746E]">
                  {detail.requisition}
                </span>
              </div>
            ) : null}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close application details"
            className="shrink-0 rounded-md border border-[#E6E4DF] bg-white p-1.5 text-[#5C5B57] hover:bg-[#FAF9F7] hover:text-[#171717]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {detailQuery.isLoading ? (
            <LoadingState label="Loading application details…" />
          ) : detailQuery.error ? (
            <ErrorState
              title="Could not load application"
              message={getErrorMessage(detailQuery.error) ?? "Request failed."}
              onRetry={() => void detailQuery.refetch()}
            />
          ) : detail ? (
            <div className="space-y-5 text-[13px]">
              {/* Success banner */}
              {successMessage ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[12px] text-[#166534]"
                >
                  <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
                  <span>{successMessage}</span>
                </div>
              ) : null}

              {/* Metadata */}
              <section aria-labelledby="app-details-meta">
                <h3
                  id="app-details-meta"
                  className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                >
                  Record summary
                </h3>
                <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 rounded-lg border border-[#EFEDE8] bg-[#FAF9F7] p-3.5 sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] text-[#76746E]">
                      Submission date
                    </dt>
                    <dd className="mt-0.5 tabular-nums text-[#171717]">
                      {submittedLabel ?? "Not recorded"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#76746E]">Last updated</dt>
                    <dd className="mt-0.5 text-[12px] tabular-nums text-[#5C5B57]">
                      {formatDateTime(detail.updatedAt)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <Link
                      to={`/opportunities?selected=${detail.opportunityId}`}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[#1D4ED8] hover:underline"
                    >
                      <span>View linked opportunity</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </Link>
                  </div>
                </dl>
              </section>

              {/* Status update */}
              <section aria-labelledby="app-update-heading">
                <div className="mb-2 flex items-center justify-between">
                  <h3
                    id="app-update-heading"
                    className="text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                  >
                    Status management
                  </h3>
                  {detail.allowedNextStatuses.length > 0 && !formOpen ? (
                    <button
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        setSuccessMessage(null);
                        setFormOpen(true);
                      }}
                      className="rounded-md border border-[#E6E4DF] bg-white px-2.5 py-1 text-[12px] font-medium text-[#171717] hover:bg-[#FAF9F7]"
                    >
                      Update status
                    </button>
                  ) : null}
                </div>

                {detail.allowedNextStatuses.length === 0 ? (
                  <p className="rounded-lg border border-[#EFEDE8] bg-[#FAF9F7] px-3.5 py-2.5 text-[12px] text-[#5C5B57]">
                    This application is in a terminal state (
                    {formatApplicationStatus(detail.status)}). No further status
                    transitions are allowed.
                  </p>
                ) : formOpen ? (
                  <form
                    onSubmit={handleSubmit}
                    className="space-y-3 rounded-lg border border-[#E6E4DF] bg-[#FAF9F7] p-3.5"
                  >
                    <div>
                      <label
                        htmlFor="next-status-select"
                        className="block text-[11px] font-medium text-[#5C5B57]"
                      >
                        Next status
                      </label>
                      <select
                        id="next-status-select"
                        value={nextStatus}
                        onChange={(e) =>
                          setNextStatus(e.target.value as ApplicationStatus)
                        }
                        required
                        disabled={eventMutation.isPending}
                        className="mt-1 h-8 w-full rounded-md border border-[#E6E4DF] bg-white px-2.5 text-[12px] text-[#171717]"
                      >
                        {detail.allowedNextStatuses.map((status) => (
                          <option key={status} value={status}>
                            {formatApplicationStatus(status)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="event-occurred-at"
                        className="block text-[11px] font-medium text-[#5C5B57]"
                      >
                        Date and time (optional)
                      </label>
                      <input
                        id="event-occurred-at"
                        type="datetime-local"
                        value={occurredAtInput}
                        onChange={(e) => setOccurredAtInput(e.target.value)}
                        disabled={eventMutation.isPending}
                        className="mt-1 h-8 w-full rounded-md border border-[#E6E4DF] bg-white px-2.5 text-[12px] text-[#171717]"
                      />
                      <p className="mt-0.5 text-[11px] text-[#76746E]">
                        Leave blank to record using the current timestamp.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="event-note-input"
                        className="block text-[11px] font-medium text-[#5C5B57]"
                      >
                        Non-sensitive note (optional)
                      </label>
                      <textarea
                        id="event-note-input"
                        rows={2}
                        maxLength={500}
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        disabled={eventMutation.isPending}
                        placeholder="e.g. Technical screen scheduled"
                        className="mt-1 w-full rounded-md border border-[#E6E4DF] bg-white px-2.5 py-1.5 text-[12px] text-[#171717] placeholder:text-[#76746E]"
                      />
                    </div>

                    {formError ? (
                      <p
                        role="alert"
                        className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-[12px] text-[#991B1B]"
                      >
                        {formError}
                      </p>
                    ) : null}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={eventMutation.isPending}
                        className="rounded-md bg-[#2563EB] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {eventMutation.isPending ? "Saving…" : "Save update"}
                      </button>
                      <button
                        type="button"
                        disabled={eventMutation.isPending}
                        onClick={() => {
                          setFormOpen(false);
                          setFormError(null);
                        }}
                        className="rounded-md border border-[#E6E4DF] bg-white px-3 py-1.5 text-[12px] font-medium text-[#5C5B57] hover:bg-[#F1EFEA]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <p className="text-[12px] text-[#5C5B57]">
                    Local record only. Allowed next statuses:{" "}
                    {detail.allowedNextStatuses
                      .map(formatApplicationStatus)
                      .join(", ")}
                    .
                  </p>
                )}
              </section>

              {/* Chronological event timeline */}
              <section aria-labelledby="app-timeline-heading">
                <h3
                  id="app-timeline-heading"
                  className="mb-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#76746E]"
                >
                  Event timeline
                </h3>
                {sortedEvents.length === 0 ? (
                  <p className="text-[12px] text-[#5C5B57]">
                    No events recorded.
                  </p>
                ) : (
                  <ol className="relative ml-2 space-y-4 border-l border-[#E6E4DF] pl-5">
                    {sortedEvents.map((ev) => (
                      <li key={ev.id} className="relative">
                        <span
                          className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#2563EB]"
                          aria-hidden="true"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <ApplicationStatusBadge status={ev.eventType} />
                          <span className="text-[11px] tabular-nums text-[#76746E]">
                            {formatDateTime(ev.occurredAt)}
                          </span>
                        </div>
                        {ev.note ? (
                          <p className="mt-1 text-[12px] text-[#5C5B57]">
                            {ev.note}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
