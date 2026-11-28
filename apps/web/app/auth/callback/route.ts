import { NextResponse } from "next/server";
import { isAllowedEmail } from "@/lib/allowlist";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Where the browser should land: the original host behind Netlify's proxy, a relative path only. */
function target(request: Request, path: string): string {
  const { origin } = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (process.env.NODE_ENV !== "development" && forwardedHost) return `https://${forwardedHost}${path}`;
  return `${origin}${path}`;
}

/** OAuth (PKCE) callback: exchange the code, then enforce ALLOWED_EMAILS. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  let next = searchParams.get("next") ?? "/inbox";
  if (!next.startsWith("/") || next.startsWith("//")) next = "/inbox";

  if (!code) return NextResponse.redirect(target(request, "/login?error=auth-failed"));
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(target(request, "/login?error=auth-failed"));

  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims?.email === "string" ? data.claims.email : null;
  if (!isAllowedEmail(email)) {
    await supabase.auth.signOut();
    return NextResponse.redirect(target(request, "/login?error=not-allowed"));
  }
  return NextResponse.redirect(target(request, next));
}
