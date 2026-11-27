import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ProfileSchema } from "@job-radar/config";
import { parse } from "yaml";
import { insertSettingIfMissing } from "./repos/settings";
import type { DbOrTx } from "./types";

const configFile = (name: string) => fileURLToPath(new URL(`../../../config/${name}`, import.meta.url));

/** Insert settings defaults from config/*.example.* when missing. Returns the keys inserted. */
export async function seedSettings(db: DbOrTx): Promise<string[]> {
  const profile = ProfileSchema.parse(parse(readFileSync(configFile("profile.example.yaml"), "utf8")));
  const candidate = { markdown: readFileSync(configFile("candidate.example.md"), "utf8") };
  const inserted: string[] = [];
  if (await insertSettingIfMissing(db, "profile", profile)) inserted.push("profile");
  if (await insertSettingIfMissing(db, "candidate", candidate)) inserted.push("candidate");
  return inserted;
}
