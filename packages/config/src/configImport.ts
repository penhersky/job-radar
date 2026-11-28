import { z } from "zod";

/** Every adapter type (docs/data-model.md → adapter_type). */
export const ADAPTER_TYPES = [
  "ashby",
  "lever",
  "greenhouse",
  "workable",
  "workday",
  "smartrecruiters",
  "recruitee",
  "rippling",
  "json",
  "html",
  "browser",
] as const;
export const AdapterTypeSchema = z.enum(ADAPTER_TYPES);

const notes = z.string().max(500).optional();

/** Single config (UI paste, POST /api/sources/{id}/config, sources:set-config). docs/adapters.md → External config import. */
export const ConfigEnvelope = z
  .object({
    version: z.literal(1),
    adapter: AdapterTypeSchema,
    /** Validated by that adapter's configSchema in proposeConfig. */
    config: z.record(z.string(), z.unknown()),
    notes,
  })
  .strict();
export type ConfigEnvelope = z.infer<typeof ConfigEnvelope>;

/** Batch (POST /api/config/batch), up to 20 items. */
export const BatchEnvelope = z
  .object({
    version: z.literal(1),
    items: z
      .array(
        z
          .object({ sourceId: z.string().min(1).max(80), adapter: AdapterTypeSchema, config: z.record(z.string(), z.unknown()), notes })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();
export type BatchEnvelope = z.infer<typeof BatchEnvelope>;

export type PastedConfig = { ok: true; envelope: ConfigEnvelope } | { ok: false; errors: { path: string; message: string }[] };

const issues = (e: z.ZodError) => e.issues.map((i) => ({ path: i.path.join("."), message: i.message }));

/**
 * The UI paste box: an envelope, or a bare config object plus the adapter chosen in the select.
 * An envelope's own adapter wins.
 */
export function parsePastedConfig(input: string | unknown, adapterFromSelect?: string): PastedConfig {
  let value: unknown = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch (e) {
      return { ok: false, errors: [{ path: "", message: `not valid JSON: ${(e as Error).message}` }] };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, errors: [{ path: "", message: "expected a JSON object" }] };
  }
  const obj = value as Record<string, unknown>;
  const looksLikeEnvelope = "version" in obj && "config" in obj;
  const candidate = looksLikeEnvelope ? obj : { version: 1, adapter: adapterFromSelect, config: obj };
  if (!looksLikeEnvelope && !adapterFromSelect) {
    return { ok: false, errors: [{ path: "adapter", message: "choose the adapter for a bare config" }] };
  }
  const parsed = ConfigEnvelope.safeParse(candidate);
  return parsed.success ? { ok: true, envelope: parsed.data } : { ok: false, errors: issues(parsed.error) };
}
