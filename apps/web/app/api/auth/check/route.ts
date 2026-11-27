import { getRoute, noQuery } from "@/lib/server/route";

export const dynamic = "force-dynamic";

/** 200 when the request's passkey is accepted (or none is needed), 401 otherwise. Used by the unlock screen. */
export const GET = getRoute(noQuery, async () => ({ ok: true }));
