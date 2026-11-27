import { describe, expect, it } from "vitest";
import { isActivePath, NAV_ITEMS } from "./nav";

describe("navigation", () => {
  it("follows the sidebar order from docs/web-ui.md", () => {
    expect(NAV_ITEMS.map((i) => i.label)).toEqual([
      "Inbox",
      "Jobs",
      "Companies",
      "Sources",
      "Applications",
      "Runs",
      "Settings",
    ]);
  });

  it("marks nested routes active but not prefix look-alikes", () => {
    expect(isActivePath("/companies/123", "/companies")).toBe(true);
    expect(isActivePath("/runs", "/runs")).toBe(true);
    expect(isActivePath("/runsx", "/runs")).toBe(false);
  });
});
