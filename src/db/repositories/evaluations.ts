import { asc, eq } from "drizzle-orm";
import type { DecisionRow } from "../../triage.js";
import type { ShortlistDatabase } from "../client.js";
import { canonicalJsonStringify } from "../hash.js";
import { evaluations } from "../schema.js";
import type { EvaluationRow } from "../schema.js";

export interface SaveEvaluationInput {
  readonly snapshotId: number;
  readonly decisionRow: DecisionRow;
  readonly policyVersion: string;
  readonly profileVersion?: string | null;
  readonly evaluatedAt?: string;
}

export function saveEvaluation(
  db: ShortlistDatabase,
  input: SaveEvaluationInput,
): EvaluationRow {
  const policyVersion = input.policyVersion.trim();
  if (policyVersion.length === 0) {
    throw new Error("policyVersion must be nonempty");
  }
  const evaluatedAt = input.evaluatedAt ?? new Date().toISOString();

  return db
    .insert(evaluations)
    .values({
      snapshotId: input.snapshotId,
      decision: input.decisionRow.decision,
      reasonsJson: canonicalJsonStringify(input.decisionRow.reasons),
      questionsJson: canonicalJsonStringify(input.decisionRow.questions),
      matchesJson: canonicalJsonStringify(input.decisionRow.matches),
      gapsJson: canonicalJsonStringify(input.decisionRow.gaps),
      policyVersion,
      profileVersion: input.profileVersion ?? null,
      evaluatedAt,
    })
    .returning()
    .get();
}

export function getEvaluationsForSnapshot(
  db: ShortlistDatabase,
  snapshotId: number,
): EvaluationRow[] {
  return db
    .select()
    .from(evaluations)
    .where(eq(evaluations.snapshotId, snapshotId))
    .orderBy(asc(evaluations.evaluatedAt), asc(evaluations.id))
    .all();
}
