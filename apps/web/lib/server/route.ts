import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { Db } from "@job-radar/db";
import { authorizeApiRequest } from "./auth";
import { getDb } from "./db";

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = "NotFoundError";
  }
}

type RouteContext = { params: Promise<Record<string, string>> };

interface HandlerArgs<Q> {
  db: Db;
  query: Q;
  params: Record<string, string>;
  req: Request;
}

/** URLSearchParams → object; repeated keys (and comma lists) become arrays. */
export function searchParamsToObject(sp: URLSearchParams): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(sp.keys())) {
    const values = sp.getAll(key).flatMap((v) => v.split(",")).filter((v) => v !== "");
    if (values.length) out[key] = values.length === 1 ? values[0]! : values;
  }
  return out;
}

/**
 * GET route handler: auth guard → zod-validated query → handler → JSON.
 * Errors: invalid query → 400, NotFoundError → 404, anything else → 500 (logged).
 */
/** Personal data: never cache responses in browsers, CDNs or Netlify's edge. */
const NO_STORE = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

export function getRoute<S extends z.ZodType>(querySchema: S, handler: (args: HandlerArgs<z.infer<S>>) => Promise<unknown>) {
  return async (req: Request, ctx: RouteContext): Promise<Response> => {
    const auth = await authorizeApiRequest();
    if (!auth.ok) return json({ error: auth.error }, auth.status);

    const parsed = querySchema.safeParse(searchParamsToObject(new URL(req.url).searchParams));
    if (!parsed.success) {
      return json(
        { error: "invalid query", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
        400,
      );
    }
    try {
      const params = (await ctx?.params) ?? {};
      const args = {
        // Lazy: routes that never query (e.g. /api/auth/check) don't need a DB connection.
        get db() {
          return getDb();
        },
        query: parsed.data,
        params,
        req,
      };
      return json(await handler(args));
    } catch (e) {
      if (e instanceof NotFoundError) return json({ error: e.message }, 404);
      console.error(`[api] ${req.method} ${new URL(req.url).pathname}`, e);
      return json({ error: "internal error" }, 500);
    }
  };
}

/** For routes with no query parameters. */
export const noQuery = z.object({}).strict();

/** Throw 404 when null. */
export function found<T>(value: T | null, what: string): T {
  if (value === null) throw new NotFoundError(what);
  return value;
}
