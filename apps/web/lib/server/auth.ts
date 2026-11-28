import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { isAllowedEmail } from "@/lib/allowlist";
import { getSessionEmail } from "@/lib/supabase/server";

export type AuthResult = { ok: true; email: string | null } | { ok: false; status: number; error: string };

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** Constant-time comparison (hashing first makes the lengths equal). */
export function secretMatches(given: string, expected: string): boolean {
  return timingSafeEqual(digest(given), digest(expected));
}

/**
 * Guard for every data route (`app/api/**`): a Supabase session whose email is in ALLOWED_EMAILS.
 * Anonymous or disallowed → 401.
 */
export async function authorizeApiRequest(): Promise<AuthResult> {
  let email: string | null;
  try {
    email = await getSessionEmail();
  } catch (e) {
    console.error("[auth] session check failed", e);
    return { ok: false, status: 401, error: "not signed in" };
  }
  if (!email) return { ok: false, status: 401, error: "not signed in" };
  if (!isAllowedEmail(email)) return { ok: false, status: 401, error: "account not allowed" };
  return { ok: true, email };
}

/**
 * Config import API (`/api/config/*`, `/api/sources/:id/config`): `Authorization: Bearer <CONFIG_API_TOKEN>`
 * when the header is present (unset token → 503, so the API is off by default), otherwise the session.
 */
export async function authorizeConfigRequest(req: Request): Promise<AuthResult> {
  const header = req.headers.get("authorization");
  if (!header) return authorizeApiRequest();
  const expected = process.env.CONFIG_API_TOKEN?.trim();
  if (!expected) return { ok: false, status: 503, error: "config API is disabled (CONFIG_API_TOKEN is not set)" };
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match || !secretMatches(match[1]!.trim(), expected)) return { ok: false, status: 401, error: "invalid token" };
  return { ok: true, email: null };
}
