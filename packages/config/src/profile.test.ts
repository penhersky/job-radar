import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { ProfileSchema } from "./profile";

const examplePath = fileURLToPath(new URL("../../../config/profile.example.yaml", import.meta.url));

describe("ProfileSchema", () => {
  it("accepts config/profile.example.yaml", () => {
    const profile = ProfileSchema.parse(parse(readFileSync(examplePath, "utf8")));
    expect(profile.filters.titles.include.length).toBeGreaterThan(0);
    expect(profile.fetch.concurrency).toBe(4);
    expect(profile.notify.timezone).toBe("Europe/Kyiv");
  });

  it("rejects an invalid regex with a readable message", () => {
    const result = ProfileSchema.safeParse({
      filters: { titles: { include: ["(unclosed"] }, location: {} },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/invalid regex/);
  });
});
