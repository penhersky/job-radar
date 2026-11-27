import { z } from "zod";

const postgresUrl = z
  .string()
  .min(1)
  .refine((v) => /^postgres(ql)?:\/\//.test(v), "must be a postgres:// or postgresql:// URL");

const emailList = z
  .string()
  .min(1)
  .transform((v) =>
    v
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )
  .pipe(z.array(z.email()).min(1));

const boolish = z
  .enum(["true", "false", "1", "0", ""])
  .default("false")
  .transform((v) => v === "true" || v === "1");

// ---------- pieces (each feature parses only what it needs) ----------

/** Web DB access: Supabase transaction pooler (port 6543). */
export const WebDbEnvSchema = z.object({ DATABASE_URL: postgresUrl });

/** Worker / migrations DB access: Supabase session pooler (port 5432). */
export const WorkerDbEnvSchema = z.object({ DATABASE_URL_SESSION: postgresUrl });

export const SupabaseAuthEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  ALLOWED_EMAILS: emailList,
});

export const AppUrlEnvSchema = z.object({ APP_URL: z.url() });

export const GithubDispatchEnvSchema = z.object({
  GITHUB_DISPATCH_TOKEN: z.string().min(1),
  GITHUB_REPO: z.string().regex(/^[\w.-]+\/[\w.-]+$/, "must look like owner/repo"),
});

/** Interim auth until Supabase Auth (M3): shared passkey for the web app's /api routes. */
export const AppPasskeyEnvSchema = z.object({
  APP_PASSKEY: z.string().min(16, "must be at least 16 characters").optional().or(z.literal("").transform(() => undefined)),
});

/** Empty/unset → the config import API is disabled (503). */
export const ConfigApiEnvSchema = z.object({
  CONFIG_API_TOKEN: z.string().min(32, "must be at least 32 characters").optional().or(z.literal("").transform(() => undefined)),
});

export const TelegramEnvSchema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  TELEGRAM_CHAT_ID: z.string().min(1),
});

/** Optional until M6 (in-app AI). */
export const LlmEnvSchema = z.object({
  LLM_PROVIDER: z.enum(["anthropic", "openai", "openrouter"]).optional().or(z.literal("").transform(() => undefined)),
  LLM_API_KEY: z.string().optional(),
  LLM_SCORE_MODEL: z.string().optional(),
  LLM_SETUP_MODEL: z.string().optional(),
  AUTO_REPAIR: boolish,
});

export const LogEnvSchema = z.object({
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

// ---------- full schemas (documentation + deploy-time checks) ----------

export const WebEnvSchema = WebDbEnvSchema.extend(SupabaseAuthEnvSchema.shape)
  .extend(AppUrlEnvSchema.shape)
  .extend(GithubDispatchEnvSchema.shape)
  .extend(ConfigApiEnvSchema.shape)
  .extend(AppPasskeyEnvSchema.shape)
  .extend(TelegramEnvSchema.partial().shape);

export const WorkerEnvSchema = WorkerDbEnvSchema.extend(TelegramEnvSchema.shape)
  .extend(AppUrlEnvSchema.shape)
  .extend(LlmEnvSchema.shape)
  .extend(LogEnvSchema.shape);

export type WebEnv = z.infer<typeof WebEnvSchema>;
export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;

// ---------- parsing ----------

export class EnvError extends Error {
  constructor(
    message: string,
    readonly variables: string[],
  ) {
    super(message);
    this.name = "EnvError";
  }
}

type EnvSource = Record<string, string | undefined>;

/**
 * Validate environment variables against a schema.
 * Throws EnvError whose message names every missing or invalid variable.
 * `source` is passed in (usually `process.env`) so this module stays browser-safe.
 */
export function parseEnv<S extends z.ZodType>(schema: S, source: EnvSource): z.infer<S> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;

  const missing = new Set<string>();
  const invalid = new Map<string, string>();
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "(root)");
    const raw = source[key];
    if (raw === undefined || raw === "") missing.add(key);
    else if (!invalid.has(key)) invalid.set(key, issue.message);
  }

  const lines: string[] = ["Invalid environment configuration."];
  if (missing.size) lines.push(`Missing: ${[...missing].join(", ")}`);
  if (invalid.size) lines.push("Invalid:", ...[...invalid].map(([k, m]) => `  - ${k}: ${m}`));
  lines.push("See .env.example and docs/ops.md.");
  throw new EnvError(lines.join("\n"), [...missing, ...invalid.keys()]);
}
