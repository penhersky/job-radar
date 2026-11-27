import { describe, expect, it } from "vitest";
import { evaluateHealth } from "./health";

describe("evaluateHealth (docs/pipeline.md step 5)", () => {
  it("ok with jobs → ok, failures reset, trusted", () => {
    expect(evaluateHealth({ consecutiveFailures: 1, lastJobCount: 4 }, { ok: true, count: 5 })).toEqual({
      status: "ok",
      consecutiveFailures: 0,
      lastError: null,
      trusted: true,
    });
  });

  it("ok with 0 jobs after 0 or unknown → ok, trusted", () => {
    expect(evaluateHealth({ consecutiveFailures: 0, lastJobCount: null }, { ok: true, count: 0 }).trusted).toBe(true);
    expect(evaluateHealth({ consecutiveFailures: 0, lastJobCount: 0 }, { ok: true, count: 0 }).status).toBe("ok");
    expect(evaluateHealth({ consecutiveFailures: 0, lastJobCount: 2 }, { ok: true, count: 0 }).status).toBe("ok");
  });

  it("ok with 0 jobs after ≥ 3 → suspect, failures + 1, not trusted", () => {
    expect(evaluateHealth({ consecutiveFailures: 0, lastJobCount: 12 }, { ok: true, count: 0 })).toEqual({
      status: "suspect",
      consecutiveFailures: 1,
      lastError: "0 jobs (previously 12)",
      trusted: false,
    });
  });

  it("first error → suspect, second → broken, never trusted", () => {
    const first = evaluateHealth({ consecutiveFailures: 0 }, { ok: false, count: 0, error: "http 503" });
    expect(first).toMatchObject({ status: "suspect", consecutiveFailures: 1, trusted: false, lastError: "http 503" });
    const second = evaluateHealth({ consecutiveFailures: 1 }, { ok: false, count: 0, error: "http 503" });
    expect(second).toMatchObject({ status: "broken", consecutiveFailures: 2, trusted: false });
  });

  it("truncates long errors to 500 characters", () => {
    const out = evaluateHealth({ consecutiveFailures: 0 }, { ok: false, count: 0, error: "e".repeat(900) });
    expect(out.lastError).toHaveLength(500);
  });
});
