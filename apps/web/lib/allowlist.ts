/** `ALLOWED_EMAILS` (comma-separated) → lowercase list. */
export function parseAllowedEmails(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Single-user app: only these Google accounts may sign in (compared lowercase). */
export function isAllowedEmail(email: string | null | undefined, raw: string | undefined = process.env.ALLOWED_EMAILS): boolean {
  if (!email) return false;
  return parseAllowedEmails(raw).includes(email.trim().toLowerCase());
}
