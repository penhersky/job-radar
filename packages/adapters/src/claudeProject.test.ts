// The Claude Project's worked examples (docs/claude-project/knowledge/examples.md) must stay valid
// for the real schemas and safety rules, or the external config tool learns wrong configs.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ConfigEnvelope } from "@job-radar/config";
import { BrowserConfig } from "./generic/browserConfig";
import { getAdapter } from "./registry";
import { checkConfigSafety } from "./safety";

const examplesPath = fileURLToPath(new URL("../../../docs/claude-project/knowledge/examples.md", import.meta.url));
const envelopes = [...readFileSync(examplesPath, "utf8").matchAll(/```json\n([\s\S]*?)```/g)]
  .map((m) => JSON.parse(m[1]!) as Record<string, unknown>)
  .filter((j) => j.version === 1 && "adapter" in j);

/** The page a generic config reads stands in for the source URL. */
const sourceUrlOf = (config: Record<string, unknown>) =>
  (config.url as string | undefined) ?? ((config.request as Record<string, unknown> | undefined)?.url as string | undefined) ?? null;

describe("docs/claude-project examples", () => {
  it("has envelopes for every generic adapter", () => {
    for (const a of ["json", "html", "browser"]) expect(envelopes.some((e) => e.adapter === a), a).toBe(true);
  });

  it.each(envelopes.map((e, i) => [i + 1, e.adapter, e] as const))("example envelope %i (%s) is valid and safe", (_i, adapter, env) => {
    const parsed = ConfigEnvelope.safeParse(env);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    const config = env.config as Record<string, unknown>;
    const schema = adapter === "browser" ? BrowserConfig : getAdapter(parsed.data!.adapter)!.configSchema;
    const c = schema.safeParse(config);
    expect(c.success, JSON.stringify(c.error?.issues)).toBe(true);
    expect(checkConfigSafety(parsed.data!.adapter, config, sourceUrlOf(config))).toEqual([]);
  });
});
