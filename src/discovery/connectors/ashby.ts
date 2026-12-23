import { z } from "zod";
import { BoardTokenSchema } from "../registry.js";
import type { DiscoverySourceDescriptor, DiscoveredOpportunity, RejectedRecord } from "../types.js";
import { BoardConnector } from "./board.js";

const optionalText = z.string().nullish();
const jobSchema = z.object({
  id: z.string().trim().min(1),
  title: z.string().refine(value => value.trim().length > 0),
  isListed: z.literal(true),
  location: optionalText,
  secondaryLocations: z.array(z.looseObject({ location: optionalText })).nullish(),
  address: z.looseObject({}).nullish(),
  department: optionalText,
  team: optionalText,
  employmentType: optionalText,
  workplaceType: optionalText,
  isRemote: z.boolean().nullish(),
  descriptionPlain: optionalText,
  descriptionHtml: optionalText,
  publishedAt: z.iso.datetime({ offset: true }).nullish(),
  compensation: z.looseObject({}).nullish(),
  jobUrl: optionalText,
});

export class AshbyConnector extends BoardConnector {
  readonly provider = "ashby";

  protected buildUrl(token: string): string {
    return "https://api.ashbyhq.com/posting-api/job-board/" +
      encodeURIComponent(BoardTokenSchema.parse(token)) + "?includeCompensation=true";
  }

  protected parse(body: string, source: DiscoverySourceDescriptor, retrievedAt: string) {
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      payload = null;
    }
    const envelope = z.object({ jobs: z.array(z.unknown()) }).safeParse(payload);
    if (!envelope.success) {
      return { ok: false, error: { code: "MALFORMED_RESPONSE", statusCode: 200,
        message: "Invalid Ashby jobs envelope", retryable: false } } as const;
    }
    const opportunities: DiscoveredOpportunity[] = [];
    const rejectedRecords: RejectedRecord[] = [];
    const seen = new Set<string>();
    envelope.data.jobs.forEach((raw, index) => {
      const parsed = jobSchema.safeParse(raw);
      if (!parsed.success) {
        rejectedRecords.push({ index, reasons: parsed.error.issues.map(issue =>
          issue.path[0] === "isListed" ? "visibility not confirmed" :
            issue.path.join(".") + ": " + issue.code) });
        return;
      }
      const { id, title, location, descriptionHtml, publishedAt, jobUrl, ...metadata } = parsed.data;
      if (seen.has(id)) {
        rejectedRecords.push({ index, reasons: ["duplicate posting id"] });
        return;
      }
      seen.add(id);
      opportunities.push({
        provider: this.provider, companyKey: source.companyKey, boardToken: source.boardToken,
        externalPostingId: id, title, internalJobId: null, requisitionId: null,
        locationText: location ?? null, postingUrl: jobUrl ?? null,
        descriptionHtml: descriptionHtml ?? null,
        departments: [metadata.department, metadata.team].filter((v): v is string => !!v),
        offices: metadata.secondaryLocations?.flatMap(item => item.location ? [item.location] : []) ?? [],
        publishedAt: publishedAt ?? null, updatedAt: null, retrievedAt, metadata,
      });
    });
    return { ok: true as const, totalReturned: envelope.data.jobs.length, opportunities, rejectedRecords };
  }
}
