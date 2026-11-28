import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "./env";

/** Paths an anonymous visitor may open. API routes answer 401 themselves instead of redirecting. */
export function isPublicPath(pathname: string): boolean {
  return pathname === "/login" || pathname.startsWith("/auth/") || pathname === "/api" || pathname.startsWith("/api/");
}

/**
 * Refresh the Supabase session cookie on every request and send anonymous page requests to /login.
 * Always return the response that `setAll` last built, or the refreshed cookies are lost.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  try {
    return await refresh(request);
  } catch (e) {
    // Misconfigured auth (missing/placeholder Supabase env): fail closed, but with a clear message.
    console.error("[auth] proxy failed", e);
    if (isPublicPath(request.nextUrl.pathname)) return NextResponse.next({ request });
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "?error=auth-config";
    return NextResponse.redirect(login);
  }
}

async function refresh(request: NextRequest): Promise<NextResponse> {
  const { url, key } = supabaseEnv();
  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });

  // Don't run code between createServerClient and getClaims: it refreshes the token.
  const { data } = await supabase.auth.getClaims();
  if (data?.claims || isPublicPath(request.nextUrl.pathname)) return response;

  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  const redirect = NextResponse.redirect(login);
  // Carry refreshed/cleared cookies and the no-cache headers over to the redirect.
  for (const c of response.cookies.getAll()) redirect.cookies.set(c);
  for (const h of ["cache-control", "expires", "pragma"]) {
    const v = response.headers.get(h);
    if (v) redirect.headers.set(h, v);
  }
  return redirect;
}
