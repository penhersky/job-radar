import "server-only";
import { redirect } from "next/navigation";
import { isAllowedEmail } from "@/lib/allowlist";
import { getSessionEmail } from "@/lib/supabase/server";

/**
 * For pages and layouts: the signed-in, allowed user's email. Anonymous → /login; a signed-in
 * account that isn't on ALLOWED_EMAILS → signed out via /auth/signout?error=not-allowed.
 */
export async function requireUser(): Promise<{ email: string }> {
  const email = await getSessionEmail();
  if (!email) redirect("/login");
  if (!isAllowedEmail(email)) redirect("/auth/signout?error=not-allowed");
  return { email };
}
