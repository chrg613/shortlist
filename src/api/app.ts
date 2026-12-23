import { registerAnalysis } from "../analysis/routes.js";
import { registerProfile } from "../profile/routes.js";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import type { DatabaseConnection } from "../db/client.js";
import { ApiError } from "./errors.js";
import { registerApiRoutes } from "./routes/index.js";

const LOCAL_HOSTNAMES = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function isAllowedHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) {
    return false;
  }
  const trimmed = hostHeader.trim();
  if (trimmed.length === 0) {
    return false;
  }
  try {
    const parsed = new URL(`http://${trimmed}`);
    return LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isAllowedOriginHeader(originHeader: string): boolean {
  try {
    const parsed = new URL(originHeader);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    return LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isJsonContentType(contentType: string | undefined): boolean {
  if (!contentType) {
    return false;
  }
  const mime = contentType.split(";")[0]?.trim().toLowerCase();
  return mime === "application/json";
}

function isFastifyBadRequestCode(err: unknown): boolean {
  if (typeof err !== "object" || err === null || !("code" in err)) {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" && code.startsWith("FST_ERR_CTP_");
}

export interface BuildAppOptions {
  readonly db: DatabaseConnection;
  readonly profileDirectory?: string;
  readonly discoveryDb?: DatabaseConnection | null;
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    // Do not log request bodies, query strings, or potentially sensitive values.
    logger: false,
    bodyLimit: 64 * 1024,
  });

  app.addHook("onRequest", async (request, reply) => {
    // Minimal defensive headers; intentionally no wildcard CORS.
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Cache-Control", "no-store");

    const hostHeader =
      typeof request.headers.host === "string"
        ? request.headers.host
        : undefined;
    if (!isAllowedHostHeader(hostHeader)) {
      throw new ApiError(400, "FORBIDDEN_HOST", "Invalid or non-local Host header");
    }

    if (WRITE_METHODS.has(request.method)) {
      const origin = request.headers.origin;
      if (origin !== undefined) {
        if (typeof origin !== "string" || !isAllowedOriginHeader(origin)) {
          throw new ApiError(
            400,
            "FORBIDDEN_ORIGIN",
            "Cross-origin write requests are not allowed",
          );
        }
      }

      const contentType =
        typeof request.headers["content-type"] === "string"
          ? request.headers["content-type"]
          : undefined;
      if (!isJsonContentType(contentType)) {
        throw new ApiError(
          400,
          "UNSUPPORTED_CONTENT_TYPE",
          "Content-Type must be application/json",
        );
      }
    }
  });

  app.setNotFoundHandler(async (_request, reply) => {
    return reply.code(404).send({
      error: {
        code: "NOT_FOUND",
        message: "Route not found",
      },
    });
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof ApiError) {
      return reply.code(err.statusCode).send(err.toBody());
    }
    if (isFastifyBadRequestCode(err)) {
      return reply.code(400).send({
        error: {
          code: "BAD_REQUEST",
          message: "Malformed JSON request body",
        },
      });
    }
    // Never expose SQL, stack traces, filesystem paths, or raw inputs.
    return reply.code(500).send({
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
      },
    });
  });

  if (options.profileDirectory) registerProfile(app, options.profileDirectory, options.db, options.discoveryDb ?? null);
  registerAnalysis(app, options.discoveryDb ?? null);
  registerApiRoutes(app, options.db, options.discoveryDb ?? null);

  return app;
}
