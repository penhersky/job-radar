// Literal process.env access so Next.js inlines the public values into the browser bundle.
// The key may be named either way: Supabase's current docs say PUBLISHABLE_KEY, older ones ANON_KEY.
export function supabaseEnv(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) must be set (see .env.example and docs/ops.md)",
    );
  }
  return { url, key };
}
