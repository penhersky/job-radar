import { getAllSettings } from "@job-radar/db";
import { getRoute, noQuery } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(noQuery, async ({ db }) => {
  const all = await getAllSettings(db);
  return {
    profile: all.profile?.value ?? null,
    candidate: all.candidate?.value ?? null,
    updatedAt: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.updatedAt])),
  };
});
