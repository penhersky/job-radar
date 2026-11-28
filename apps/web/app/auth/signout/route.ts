import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const ERRORS = new Set(["not-allowed"]);

async function signOut(request: Request) {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  const error = new URL(request.url).searchParams.get("error");
  const login = new URL("/login", request.url);
  if (error && ERRORS.has(error)) login.searchParams.set("error", error);
  return NextResponse.redirect(login, { status: 303 });
}

/** The top bar's Sign out form. */
export const POST = signOut;
/** requireUser() redirects disallowed accounts here. */
export const GET = signOut;
