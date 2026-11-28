import { describe, expect, it } from "vitest";
import { isAllowedEmail, parseAllowedEmails } from "./allowlist";

describe("allowlist", () => {
  it("parses a comma list, lowercased", () => {
    expect(parseAllowedEmails(" Me@Example.com, other@x.io ,")).toEqual(["me@example.com", "other@x.io"]);
    expect(parseAllowedEmails(undefined)).toEqual([]);
  });

  it("compares case-insensitively and rejects missing emails", () => {
    expect(isAllowedEmail("ME@example.com", "me@example.com")).toBe(true);
    expect(isAllowedEmail("someone@example.com", "me@example.com")).toBe(false);
    expect(isAllowedEmail(null, "me@example.com")).toBe(false);
    expect(isAllowedEmail("me@example.com", "")).toBe(false);
  });
});
