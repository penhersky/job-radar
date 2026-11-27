import "server-only";

/**
 * Guard for every data route (`app/api/**`).
 *
 * Until Supabase Auth lands (M3), data routes are open only outside production
 * (`next dev`, tests) and return 401 in production, so a deployed app never exposes
 * personal data without sign-in. M3 replaces this with `requireUser()` + ALLOWED_EMAILS.
 */
export async function authorizeApiRequest(): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (process.env.NODE_ENV !== "production") return { ok: true };
  return { ok: false, status: 401, error: "sign-in is not configured yet (M3)" };
}
