import { asc, eq } from "drizzle-orm";
import type { ShortlistDatabase } from "../client.js";
import { applicationEvents, applications } from "../schema.js";
import type {
  ApplicationEventRow,
  ApplicationRow,
  ApplicationStatus,
} from "../schema.js";

export interface RecordApplicationInput {
  readonly opportunityId: number;
  readonly status?: ApplicationStatus;
  readonly submittedAt?: string | null;
  readonly occurredAt?: string;
  readonly note?: string | null;
}

export interface RecordApplicationResult {
  readonly application: ApplicationRow;
  readonly event: ApplicationEventRow;
}

export interface RecordApplicationStatusChangeInput {
  readonly applicationId: number;
  readonly status: ApplicationStatus;
  readonly occurredAt?: string;
  readonly note?: string | null;
}

export interface ApplicationHistoryResult {
  readonly application: ApplicationRow;
  readonly events: ApplicationEventRow[];
}

export function getApplicationByOpportunity(
  db: ShortlistDatabase,
  opportunityId: number,
): ApplicationRow | null {
  const row = db
    .select()
    .from(applications)
    .where(eq(applications.opportunityId, opportunityId))
    .get();
  return row ?? null;
}

export function recordApplication(
  db: ShortlistDatabase,
  input: RecordApplicationInput,
): RecordApplicationResult {
  const status = input.status ?? "submitted";
  const now = input.occurredAt ?? new Date().toISOString();
  const submittedAt =
    input.submittedAt !== undefined
      ? input.submittedAt
      : status === "submitted"
        ? now
        : null;

  return db.transaction((tx) => {
    const application = tx
      .insert(applications)
      .values({
        opportunityId: input.opportunityId,
        status,
        submittedAt,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

    const event = tx
      .insert(applicationEvents)
      .values({
        applicationId: application.id,
        eventType: status,
        occurredAt: now,
        note: input.note ?? null,
      })
      .returning()
      .get();

    return { application, event };
  });
}

export function recordApplicationStatusChange(
  db: ShortlistDatabase,
  input: RecordApplicationStatusChangeInput,
): RecordApplicationResult {
  const occurredAt = input.occurredAt ?? new Date().toISOString();

  return db.transaction((tx) => {
    const existing = tx
      .select()
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .get();
    if (!existing) {
      throw new Error(`Application not found: ${input.applicationId}`);
    }

    // Append-only event history; prior events are never modified or deleted.
    const event = tx
      .insert(applicationEvents)
      .values({
        applicationId: existing.id,
        eventType: input.status,
        occurredAt,
        note: input.note ?? null,
      })
      .returning()
      .get();

    const application = tx
      .update(applications)
      .set({
        status: input.status,
        updatedAt: occurredAt,
        submittedAt:
          existing.submittedAt !== null
            ? existing.submittedAt
            : input.status === "submitted"
              ? occurredAt
              : null,
      })
      .where(eq(applications.id, existing.id))
      .returning()
      .get();

    return { application, event };
  });
}

export function getApplicationHistory(
  db: ShortlistDatabase,
  applicationId: number,
): ApplicationHistoryResult | null {
  const application = db
    .select()
    .from(applications)
    .where(eq(applications.id, applicationId))
    .get();
  if (!application) {
    return null;
  }

  const events = db
    .select()
    .from(applicationEvents)
    .where(eq(applicationEvents.applicationId, application.id))
    .orderBy(asc(applicationEvents.occurredAt), asc(applicationEvents.id))
    .all();

  return { application, events };
}
