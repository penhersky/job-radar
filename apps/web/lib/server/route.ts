import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ConflictError, type Db } from "@job-radar/db";
import { authorizeApiRequest, authorizeConfigRequest, type AuthResult } from "./auth";
import { getDb } from "./db";

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = "NotFoundError";
  }
}

/** A request that's well-formed but can't be done (→ 400 with a message). */
export class BadRequestError extends Error {
  constructor(
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "BadRequestError";
  }
}

type RouteContext = { params: Promise<Record<string, string>> };

export interface HandlerArgs<Q, B> {
  db: Db;
  query: Q;
  body: B;
  params: Record<string, string>;
  req: Request;
  auth: Extract<AuthResult, { ok: true }>;
}

/** Return this from a handler to choose the status code (default 200). */
export class Reply {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {}
}
export const reply = (status: number, body: unknown) => new Reply(status, body);

/** URLSearchParams → object; repeated keys (and comma lists) become arrays. */
export function searchParamsToObject(sp: URLSearchParams): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(sp.keys())) {
    const values = sp.getAll(key).flatMap((v) => v.split(",")).filter((v) => v !== "");
    if (values.length) out[key] = values.length === 1 ? values[0]! : values;
  }
  return out;
}

/** Personal data: never cache responses in browsers, CDNs or Netlify's edge. */
const NO_STORE = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
/** zod issues as `{ path: "a.b.2", message }` (the 400 body format). */
export const zodIssues = (e: z.ZodError) => e.issues.map((i) => ({ path: i.path.join("."), message: i.message }));

export interface RouteSpec<QS extends z.ZodType, BS extends z.ZodType> {
  query?: QS;
  body?: BS;
  /** `session` (default): signed-in allowed user. `config`: bearer CONFIG_API_TOKEN, or the session. */
  auth?: "session" | "config";
}

/**
 * Route handler: auth guard → zod-validated query (unknown params → 400) and JSON body → handler → JSON.
 * Errors: NotFoundError → 404, ConflictError → 409, BadRequestError → 400, anything else → 500 (logged).
 */
export function route<QS extends z.ZodType = typeof noQuery, BS extends z.ZodType = z.ZodUndefined>(
  spec: RouteSpec<QS, BS>,
  handler: (args: HandlerArgs<z.infer<QS>, z.infer<BS>>) => Promise<unknown>,
) {
  return async (req: Request, ctx: RouteContext): Promise<Response> => {
    const auth = spec.auth === "config" ? await authorizeConfigRequest(req) : await authorizeApiRequest();
    if (!auth.ok) return json({ error: auth.error }, auth.status);

    const query = (spec.query ?? noQuery).safeParse(searchParamsToObject(new URL(req.url).searchParams));
    if (!query.success) return json({ error: "invalid query", issues: zodIssues(query.error) }, 400);

    let body: unknown = undefined;
    if (spec.body) {
      let raw: unknown;
      try {
        raw = await req.json();
      } catch {
        return json({ error: "invalid JSON body" }, 400);
      }
      const parsed = spec.body.safeParse(raw);
      if (!parsed.success) return json({ error: "invalid body", issues: zodIssues(parsed.error) }, 400);
      body = parsed.data;
    }

    try {
      const params = (await ctx?.params) ?? {};
      const args = {
        // Lazy: routes that never query don't need a DB connection.
        get db() {
          return getDb();
        },
        query: query.data as z.infer<QS>,
        body: body as z.infer<BS>,
        params,
        req,
        auth,
      };
      const out = await handler(args);
      if (out instanceof Response) {
        // A non-JSON body (CSV export): passed through, still never cached.
        out.headers.set("Cache-Control", NO_STORE["Cache-Control"]);
        return out;
      }
      return out instanceof Reply ? json(out.body, out.status) : json(out);
    } catch (e) {
      if (e instanceof NotFoundError) return json({ error: e.message }, 404);
      if (e instanceof ConflictError) return json({ error: e.message }, 409);
      if (e instanceof BadRequestError) return json({ error: e.message, details: e.details }, 400);
      console.error(`[api] ${req.method} ${new URL(req.url).pathname}`, e);
      return json({ error: "internal error" }, 500);
    }
  };
}

/** For routes with no query parameters. */
export const noQuery = z.object({}).strict();

/** GET with a query schema. */
export function getRoute<S extends z.ZodType>(querySchema: S, handler: (args: HandlerArgs<z.infer<S>, undefined>) => Promise<unknown>) {
  return route({ query: querySchema }, handler);
}

/** POST/PATCH with a JSON body schema (and optionally a query schema). */
export function writeRoute<BS extends z.ZodType, QS extends z.ZodType = typeof noQuery>(
  bodySchema: BS,
  handler: (args: HandlerArgs<z.infer<QS>, z.infer<BS>>) => Promise<unknown>,
  opts: { query?: QS; auth?: "session" | "config" } = {},
) {
  return route({ body: bodySchema, query: opts.query, auth: opts.auth }, handler);
}

/** Throw 404 when null (or false). */
export function found<T>(value: T | null | false, what: string): T {
  if (value === null || value === false) throw new NotFoundError(what);
  return value;
}

/** `params.id` as a uuid, else 404 (a malformed id can't exist). */
export function uuidParam(params: Record<string, string>, what: string): string {
  const id = z.uuid().safeParse(params.id);
  if (!id.success) throw new NotFoundError(what);
  return id.data;
}

export { kyivToday } from "@/lib/format";
