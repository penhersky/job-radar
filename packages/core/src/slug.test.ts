import { describe, expect, it } from "vitest";
import { slugify, uniqueSlug } from "./slug";

describe("slugify", () => {
  it.each([
    ["ElevenLabs", "elevenlabs"],
    ["Wynd Labs", "wynd-labs"],
    ["DuckDuckGo, Inc.", "duckduckgo-inc"],
    ["Zéfir & Co", "zefir-and-co"],
    ["  --Supabase--  ", "supabase"],
    ["Київстар", "source"],
  ])("%j → %j", (input, expected) => expect(slugify(input)).toBe(expected));
});

describe("uniqueSlug", () => {
  it("appends -2, -3 for taken slugs", () => {
    expect(uniqueSlug("acme", new Set())).toBe("acme");
    expect(uniqueSlug("acme", new Set(["acme"]))).toBe("acme-2");
    expect(uniqueSlug("acme", new Set(["acme", "acme-2"]))).toBe("acme-3");
  });
});
