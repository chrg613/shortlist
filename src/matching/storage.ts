import type { DatabaseConnection } from "../db/client.js";
import { identityKey } from "../triage.js";
import { NORMALIZER_VERSION } from "../discovery/normalization/types.js";
import { LATEST_VERSION_AND_NORM_CTES, selectedVersion, effectiveType } from "../api/services/discovery.js";
import type { Posting } from "./requirements.js";

export function readJobs(discovery: DatabaseConnection, history?: DatabaseConnection): Posting[] {
  const rows = discovery.sqlite.prepare(`
    ${LATEST_VERSION_AND_NORM_CTES}
    SELECT sp.id, ds.provider, ds.board_token AS board, sp.external_posting_id AS externalId, coalesce(sp.requisition_id,cv.requisition_id) AS requisition,
      coalesce(cv.posting_url,sp.posting_url) AS url, ds.display_name AS company, coalesce(np.clean_title, cv.title) AS title,
      coalesce(np.clean_description, '') AS description, cv.departments_json AS departments,
      coalesce(np.countries_json,'[]') AS countries, coalesce(cv.location_text,'') AS location,
      coalesce(np.work_mode,'unknown') AS mode, coalesce(${effectiveType},'unknown') AS type,
      coalesce(np.career_stage,'unknown') AS stage, cv.metadata_json AS metadata
    FROM source_postings sp JOIN current_versions cv ON cv.source_posting_id=sp.id
    JOIN discovery_sources ds ON ds.id=sp.source_id
    LEFT JOIN normalized_postings np ON np.posting_version_id=cv.version_id AND ${selectedVersion}
  `).all(NORMALIZER_VERSION) as (Omit<Posting,"departments"|"countries"|"metadata"> &
    { departments: string; countries: string; metadata: string })[];
  const flags = new Map<string, Set<string>>();
  if (history) {
    const records = history.sqlite.prepare(`
      SELECT c.normalized_name AS employer,o.normalized_requisition AS req,o.source_url AS url,
      o.lifecycle_status AS life, a.id AS applied,
      EXISTS(SELECT 1 FROM job_snapshots s JOIN evaluations e ON s.id=e.snapshot_id
             WHERE s.opportunity_id=o.id AND e.decision='BLOCK') AS blocked
      FROM opportunities o JOIN companies c ON c.id=o.company_id
      LEFT JOIN applications a ON a.opportunity_id=o.id
    `).all() as { employer: string; req: string; url: string|null; life: string; applied: number|null; blocked: number }[];
    for (const row of records) {
      for (const key of [identityKey(row.employer,row.req),row.url]) {
        if (!key) continue;
        const set = flags.get(key) ?? new Set();
        if (row.applied) set.add("applied");
        if (row.blocked) set.add("blocked");
        if (row.life === "closed") set.add("closed");
        flags.set(key,set);
      }
    }
  }
  return rows.map(row => {
    const keys = [row.url && /\/(?:jobs?|positions?|postings?)\/[^/?#]+/i.test(row.url)?row.url:null, row.requisition && identityKey(row.company,row.requisition)];
    const has = (flag: string) => keys.some(k => k && flags.get(k)?.has(flag));
    return { ...row, departments: JSON.parse(row.departments), countries: JSON.parse(row.countries),
      metadata: JSON.parse(row.metadata), applied: has("applied"), blocked: has("blocked"), closed: has("closed") };
  });
}
