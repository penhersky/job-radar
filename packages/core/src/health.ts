import type { SourceStatus } from "./types";

export interface HealthPrev {
  consecutiveFailures: number;
  lastJobCount?: number | null;
}

export interface HealthResult {
  ok: boolean;
  /** Jobs returned (raw, before filtering). Ignored when !ok. */
  count: number;
  error?: string;
}

export interface HealthOutcome {
  status: Extract<SourceStatus, "ok" | "suspect" | "broken">;
  consecutiveFailures: number;
  lastError: string | null;
  /** Only trusted results may close jobs. */
  trusted: boolean;
}

/** Previous count at or above this makes a sudden 0 suspicious. */
export const SUSPECT_ZERO_THRESHOLD = 3;
const MAX_ERROR = 500;

/** Source health after one fetch (docs/pipeline.md step 5). */
export function evaluateHealth(prev: HealthPrev, result: HealthResult): HealthOutcome {
  if (result.ok) {
    if (result.count > 0) return { status: "ok", consecutiveFailures: 0, lastError: null, trusted: true };
    if ((prev.lastJobCount ?? 0) >= SUSPECT_ZERO_THRESHOLD) {
      return {
        status: "suspect",
        consecutiveFailures: prev.consecutiveFailures + 1,
        lastError: `0 jobs (previously ${prev.lastJobCount})`,
        trusted: false,
      };
    }
    return { status: "ok", consecutiveFailures: 0, lastError: null, trusted: true };
  }

  const failures = prev.consecutiveFailures + 1;
  return {
    status: failures >= 2 ? "broken" : "suspect",
    consecutiveFailures: failures,
    lastError: (result.error ?? "unknown error").slice(0, MAX_ERROR),
    trusted: false,
  };
}
