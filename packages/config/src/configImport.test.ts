import { describe, expect, it } from "vitest";
import { BatchEnvelope, ConfigEnvelope, parsePastedConfig } from "./configImport";

describe("config import envelopes", () => {
  it("accepts a valid single envelope and rejects unknown keys / adapters / long notes", () => {
    expect(ConfigEnvelope.safeParse({ version: 1, adapter: "ashby", config: { board: "x" }, notes: "from tool" }).success).toBe(true);
    expect(ConfigEnvelope.safeParse({ version: 2, adapter: "ashby", config: {} }).success).toBe(false);
    expect(ConfigEnvelope.safeParse({ version: 1, adapter: "magic", config: {} }).success).toBe(false);
    expect(ConfigEnvelope.safeParse({ version: 1, adapter: "ashby", config: {}, extra: 1 }).success).toBe(false);
    expect(ConfigEnvelope.safeParse({ version: 1, adapter: "ashby", config: {}, notes: "x".repeat(501) }).success).toBe(false);
  });

  it("batch: 1–20 items with source ids", () => {
    const item = { sourceId: "railway", adapter: "html", config: { url: "https://railway.com" } };
    expect(BatchEnvelope.safeParse({ version: 1, items: [item] }).success).toBe(true);
    expect(BatchEnvelope.safeParse({ version: 1, items: [] }).success).toBe(false);
    expect(BatchEnvelope.safeParse({ version: 1, items: Array(21).fill(item) }).success).toBe(false);
  });
});

describe("parsePastedConfig", () => {
  it("parses an envelope (its adapter wins over the select)", () => {
    expect(parsePastedConfig('{"version":1,"adapter":"lever","config":{"site":"acme"}}', "ashby")).toEqual({
      ok: true,
      envelope: { version: 1, adapter: "lever", config: { site: "acme" } },
    });
  });

  it("wraps a bare config with the selected adapter", () => {
    expect(parsePastedConfig('{"board":"elevenlabs"}', "ashby")).toEqual({
      ok: true,
      envelope: { version: 1, adapter: "ashby", config: { board: "elevenlabs" } },
    });
    expect(parsePastedConfig('{"board":"elevenlabs"}')).toMatchObject({ ok: false, errors: [{ path: "adapter" }] });
  });

  it("reports bad JSON and non-objects", () => {
    expect(parsePastedConfig("{oops")).toMatchObject({ ok: false, errors: [{ message: expect.stringMatching(/^not valid JSON/) }] });
    expect(parsePastedConfig("[1,2]", "ashby")).toMatchObject({ ok: false, errors: [{ message: "expected a JSON object" }] });
  });
});
