import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { PASSKEY_HEADER } from "@/lib/api/passkey-header";

export type AuthResult = { ok: true } | { ok: false; status: number; error: string };

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** Constant-time comparison (hashing first makes the lengths equal). */
export function passkeyMatches(given: string, expected: string): boolean {
  return timingSafeEqual(digest(given), digest(expected));
}

/**
 * Guard for every data route (`app/api/**`), interim until Supabase Auth (M3).
 *
 * - `APP_PASSKEY` set: the request must carry it in the `X-App-Passkey` header.
 * - `APP_PASSKEY` unset: open outside production (local dev, tests); 401 in production,
 *   so a deployed app never exposes data by accident.
 */
export function authorizeApiRequest(req: Request): AuthResult {
  const expected = process.env.APP_PASSKEY?.trim();
  if (!expected) {
    return process.env.NODE_ENV === "production"
      ? { ok: false, status: 401, error: "APP_PASSKEY is not configured on the server" }
      : { ok: true };
  }
  const given = req.headers.get(PASSKEY_HEADER)?.trim();
  if (!given) return { ok: false, status: 401, error: "passkey required" };
  if (!passkeyMatches(given, expected)) return { ok: false, status: 401, error: "invalid passkey" };
  return { ok: true };
}
