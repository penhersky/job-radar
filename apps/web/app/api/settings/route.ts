import { ProfileSchema } from "@job-radar/config";
import { getAllSettings } from "@job-radar/db";
import { getRoute, noQuery } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(noQuery, async ({ db }) => {
  const all = await getAllSettings(db);
  // Defaults filled in (e.g. fields added after the row was seeded), so the form sees every field.
  const profile = ProfileSchema.safeParse(all.profile?.value);
  return {
    profile: profile.success ? profile.data : (all.profile?.value ?? null),
    candidate: all.candidate?.value ?? null,
    updatedAt: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.updatedAt])),
  };
});
