import { describe, expect, it } from "vitest";
import { groupByStatus, sortApplications, type ApplicationItem } from "./applications";

const app = (id: string, over: Partial<ApplicationItem>): ApplicationItem =>
  ({ id, appliedOn: "2026-11-01", companyName: "Acme", position: "Dev", status: "applied", needFollowUp: false, verdict: null, hrCallDate: null, ...over }) as ApplicationItem;

const items = [
  app("a", { appliedOn: "2026-11-03", companyName: "beta", status: "screening", hrCallDate: "2026-11-10" }),
  app("b", { appliedOn: "2026-11-05", companyName: "Alpha", needFollowUp: true }),
  app("c", { appliedOn: "2026-10-01", companyName: "gamma", status: "rejected", verdict: "Skip" }),
];

describe("sortApplications", () => {
  it("sorts by applied date, company (case-insensitive) and pipeline status", () => {
    expect(sortApplications(items, "appliedOn", "desc").map((a) => a.id)).toEqual(["b", "a", "c"]);
    expect(sortApplications(items, "company", "asc").map((a) => a.id)).toEqual(["b", "a", "c"]);
    expect(sortApplications(items, "status", "asc").map((a) => a.id)).toEqual(["b", "a", "c"]);
    expect(sortApplications(items, "followUp", "asc")[0]!.id).toBe("b");
  });
  it("puts empty values last in both directions", () => {
    expect(sortApplications(items, "hrCallDate", "asc")[0]!.id).toBe("a");
    expect(sortApplications(items, "hrCallDate", "desc")[0]!.id).toBe("a");
    expect(sortApplications(items, "verdict", "desc")[0]!.id).toBe("c");
  });
});

describe("groupByStatus", () => {
  it("has a column for every status, newest first", () => {
    const g = groupByStatus([...items, app("d", { appliedOn: "2026-11-09" })]);
    expect(Object.keys(g)).toHaveLength(10);
    expect(g.applied.map((a) => a.id)).toEqual(["d", "b"]);
    expect(g.draft).toEqual([]);
  });
});
