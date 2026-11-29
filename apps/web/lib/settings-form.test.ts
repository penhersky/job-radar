import { describe, expect, it } from "vitest";
import { ProfileSchema } from "@job-radar/config";
import { draftFromProfile, explainReason, issuesToFieldErrors, profileFromDraft, regexLineErrors, toLines } from "./settings-form";

const profile = ProfileSchema.parse({
  skipInterestLevels: ["Need replase"],
  interestOrder: ["Interst"],
  fetch: { concurrency: 3 },
  filters: {
    titles: { include: ["engineer", "developer"], exclude: ["\\bsales\\b"], searchTerms: ["engineer"] },
    location: { accept: ["europe"], reject: [], restrictedRegions: ["\\bUS\\b"], allowCities: ["Kyiv"] },
  },
});

describe("settings form draft", () => {
  it("round-trips a profile and keeps fields the form doesn't show", () => {
    const d = draftFromProfile(profile);
    expect(d.lists.titleInclude).toBe("engineer\ndeveloper");
    expect(d.notifyEnabled).toBe(true);
    expect(profileFromDraft(profile, d)).toEqual(profile);

    const next = profileFromDraft(profile, { ...d, lists: { ...d.lists, titleExclude: "  intern \n\n\\bsales\\b\n" }, minScoreToNotify: "70", notifyEnabled: false });
    expect(next.filters.titles.exclude).toEqual(["intern", "\\bsales\\b"]);
    expect(next.scoring.minScoreToNotify).toBe(70);
    expect(next.notify).toEqual({ enabled: false, notifyWhenEmpty: false, timezone: "Europe/Kyiv" });
    expect(next.fetch.concurrency).toBe(3);
    expect(next.interestOrder).toEqual(["Interst"]);
    expect(profile.filters.titles.exclude).toEqual(["\\bsales\\b"]);
  });

  it("an empty number field fails schema validation instead of becoming 0", () => {
    const d = draftFromProfile(profile);
    expect(ProfileSchema.safeParse(profileFromDraft(profile, { ...d, maxCallsPerRun: "" })).success).toBe(false);
  });

  it("toLines trims and drops blank lines", () => {
    expect(toLines(" a \r\n\n b")).toEqual(["a", "b"]);
  });
});

describe("regexLineErrors", () => {
  it("names the bad lines by their line number", () => {
    expect(regexLineErrors("ok\n\n(foo\n[a-")).toEqual([expect.stringMatching(/^line 3: invalid regex/), expect.stringMatching(/^line 4: invalid regex/)]);
    expect(regexLineErrors("engineer\n\\bdev\\b")).toEqual([]);
  });
});

describe("issuesToFieldErrors", () => {
  it("maps list items, scalars and unknown paths", () => {
    expect(
      issuesToFieldErrors([
        { path: "filters.titles.include.2", message: "invalid regex: x" },
        { path: "filters.titles.include", message: "Too small" },
        { path: "scoring.maxCallsPerRun", message: "Too big" },
        { path: "fetch.concurrency", message: "bad" },
      ]),
    ).toEqual({ titleInclude: ["item 3: invalid regex: x", "Too small"], maxCallsPerRun: ["Too big"], form: ["fetch.concurrency: bad"] });
  });
});

describe("explainReason", () => {
  it("turns core reason codes into sentences", () => {
    expect(explainReason("title:engineer")).toBe("Title matches /engineer/");
    expect(explainReason("remote-restricted:US only")).toContain("US only");
    expect(explainReason("location-accepted:a:b")).toBe("Location matches /a:b/");
    expect(explainReason("something-new")).toBe("something-new");
  });
});
