import { eq } from "drizzle-orm";
import { CandidateSchema, ProfileSchema, type Candidate, type Profile } from "@job-radar/config";
import { settings } from "../schema/index";
import type { DbOrTx } from "../types";

export type SettingKey = "profile" | "candidate";

export async function getSettingRaw(db: DbOrTx, key: SettingKey): Promise<unknown | undefined> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key));
  return row?.value;
}

/** Insert only if the key is missing. Returns true when inserted. */
export async function insertSettingIfMissing(db: DbOrTx, key: SettingKey, value: unknown): Promise<boolean> {
  const rows = await db.insert(settings).values({ key, value }).onConflictDoNothing({ target: settings.key }).returning({ key: settings.key });
  return rows.length > 0;
}

export async function upsertSetting(db: DbOrTx, key: SettingKey, value: unknown): Promise<void> {
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

const SETTING_SCHEMAS = { profile: ProfileSchema, candidate: CandidateSchema } as const;

/**
 * Settings page → save. The value is parsed with its schema (defaults filled in) before it's stored;
 * an invalid value throws the ZodError (route handlers validate first and answer 400).
 */
export async function saveSetting(db: DbOrTx, key: SettingKey, value: unknown): Promise<{ updatedAt: Date }> {
  const parsed: unknown = SETTING_SCHEMAS[key].parse(value);
  const [row] = await db
    .insert(settings)
    .values({ key, value: parsed })
    .onConflictDoUpdate({ target: settings.key, set: { value: parsed, updatedAt: new Date() } })
    .returning({ updatedAt: settings.updatedAt });
  return { updatedAt: row!.updatedAt };
}

/** settings.profile, validated. Throws if missing (run `pnpm db:seed`) or invalid. */
export async function getProfile(db: DbOrTx): Promise<Profile> {
  const raw = await getSettingRaw(db, "profile");
  if (raw === undefined) throw new Error("settings.profile is missing; run `pnpm db:seed`");
  return ProfileSchema.parse(raw);
}

export async function getCandidate(db: DbOrTx): Promise<Candidate | null> {
  const raw = await getSettingRaw(db, "candidate");
  return raw === undefined ? null : CandidateSchema.parse(raw);
}
