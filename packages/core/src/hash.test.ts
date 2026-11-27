import { describe, expect, it } from "vitest";
import { sha1Hex } from "./hash";

describe("sha1Hex", () => {
  it("matches known SHA-1 vectors", () => {
    expect(sha1Hex("")).toBe("da39a3ee5e6b4b0d3255bfef95601890afd80709");
    expect(sha1Hex("abc")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
  });

  it("hashes unicode as UTF-8", () => {
    expect(sha1Hex("Київ")).toHaveLength(40);
  });
});
