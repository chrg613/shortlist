import type { FastifyInstance } from "fastify";
import type { z } from "zod";
import type { DatabaseConnection } from "../../db/client.js";
import { validateWithSchema } from "../../schemas.js";
import { ApiError } from "../errors.js";
import {
  ApplicationsQuerySchema,
  CompaniesQuerySchema,
  CreateApplicationBodySchema,
  CreateApplicationEventBodySchema,
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  DiscoveryJobsQuerySchema,
  IdParamsSchema,
  OpportunitiesQuerySchema,
} from "../schemas.js";
import {
  getDiscoveryJobDetail,
  getDiscoveryOverview,
  listDiscoveryJobs,
} from "../services/discovery.js";
import {
  createApplicationEvent,
  createApplicationRecord,
  getApplicationDetail,
  getHealth,
  getOpportunityDetail,
  getOverview,
  listApplications,
  listCompanies,
  listOpportunities,
  listOpportunityEvaluations,
  listOpportunitySnapshots,
} from "../services/shortlist.js";

function parseInput<T>(
  schema: z.ZodType<T>,
  raw: unknown,
  label: string,
): T {
  const result = validateWithSchema(schema, raw, label);
  if (!result.ok) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Invalid ${label}`,
      result.errors,
    );
  }
  return result.value;
}

export function registerApiRoutes(
  app: FastifyInstance,
  conn: DatabaseConnection|null,
  discoveryConn: DatabaseConnection | null = null,
): void {
  app.get("/api/discovery/overview", async () => {
    return { data: getDiscoveryOverview(discoveryConn) };
  });

  app.get("/api/discovery/jobs", async (request) => {
    const query = parseInput(
      DiscoveryJobsQuerySchema,
      request.query,
      "query",
    );
    return listDiscoveryJobs(discoveryConn, query);
  });

  app.get("/api/discovery/jobs/:id", async (request) => {
    const params = parseInput(IdParamsSchema, request.params, "params");
    return { data: getDiscoveryJobDetail(discoveryConn, params.id) };
  });
  if(!conn)return;
  app.get("/api/health", async () => {
    return { data: getHealth(conn) };
  });

  app.get("/api/overview", async () => {
    return { data: getOverview(conn) };
  });

  app.get("/api/companies", async (request) => {
    const query = parseInput(CompaniesQuerySchema, request.query, "query");
    return listCompanies(
      conn,
      query.page ?? DEFAULT_PAGE,
      query.pageSize ?? DEFAULT_PAGE_SIZE,
      query.search,
    );
  });

  app.get("/api/opportunities", async (request) => {
    const query = parseInput(OpportunitiesQuerySchema, request.query, "query");
    return listOpportunities(conn, query);
  });

  app.get("/api/opportunities/:id", async (request) => {
    const params = parseInput(IdParamsSchema, request.params, "params");
    return { data: getOpportunityDetail(conn, params.id) };
  });

  app.get("/api/opportunities/:id/snapshots", async (request) => {
    const params = parseInput(IdParamsSchema, request.params, "params");
    return { data: listOpportunitySnapshots(conn, params.id) };
  });

  app.get("/api/opportunities/:id/evaluations", async (request) => {
    const params = parseInput(IdParamsSchema, request.params, "params");
    return { data: listOpportunityEvaluations(conn, params.id) };
  });

  app.get("/api/applications", async (request) => {
    const query = parseInput(ApplicationsQuerySchema, request.query, "query");
    return listApplications(conn, query);
  });

  app.get("/api/applications/:id", async (request) => {
    const params = parseInput(IdParamsSchema, request.params, "params");
    return { data: getApplicationDetail(conn, params.id) };
  });

  app.post("/api/applications", async (request, reply) => {
    const body = parseInput(CreateApplicationBodySchema, request.body, "body");
    const created = createApplicationRecord(conn, body);
    return reply.code(201).send({ data: created });
  });

  app.post("/api/applications/:id/events", async (request, reply) => {
    const params = parseInput(IdParamsSchema, request.params, "params");
    const body = parseInput(
      CreateApplicationEventBodySchema,
      request.body,
      "body",
    );
    const result = createApplicationEvent(conn, params.id, body);
    return reply.code(201).send({ data: result });
  });
}
