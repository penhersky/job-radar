import { describe, expect, it } from "vitest";
import { buildDigest, type DigestCandidate, type DigestInput } from "@job-radar/core";
import { redactSecrets, renderDigest, renderFailure } from "./render";

const APP = "https://jobradar.example.com/";
let n = 0;
const cand = (p: Partial<DigestCandidate>): DigestCandidate => ({
  id: `j${++n}`,
  companyName: "Acme",
  companyId: null,
  interest: null,
  size: null,
  title: "Engineer",
  url: "https://x.com/1",
  location: null,
  filter: "pass",
  score: null,
  firstSeenAt: new Date("2026-11-20T00:00:00Z"),
  ...p,
});
const digest = (p: Partial<DigestInput>) =>
  buildDigest({
    candidates: [],
    newlyBroken: [],
    now: new Date("2026-11-27T06:00:00Z"),
    timezone: "Europe/Kyiv",
    interestOrder: ["Interst", "Can be"],
    scoring: { enabled: false, minScoreToNotify: 60 },
    ...p,
  });

describe("renderDigest", () => {
  it("renders groups, review and broken sections", () => {
    const m = digest({
      candidates: [
        cand({ id: "e1", companyName: "ElevenLabs", companyId: "c1", interest: "Interst", size: "X-Large (1k-2k)", title: "Full-Stack Engineer (Frontend Leaning)", url: "https://jobs.ashbyhq.com/elevenlabs/1", location: "Remote, Europe" }),
        cand({ id: "s1", companyName: "Supabase", companyId: "c2", interest: "Can be", size: "Medium (40-100)", title: "Software Engineer – AI Tooling", url: "https://jobs.ashbyhq.com/supabase/2", location: "Remote" }),
        cand({ id: "r1", companyName: "Railway", filter: "review", title: "Senior Software Engineer", url: "https://jobs.ashbyhq.com/railway/3", location: "Remote (US)" }),
      ],
      newlyBroken: [{ sourceId: "truckerpath", ownerName: "Truckerpath", error: "http 403" }],
    });
    const msgs = renderDigest(m, { appUrl: APP });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.jobIds).toEqual(["e1", "s1", "r1"]);
    expect(msgs[0]!.text).toMatchSnapshot();
  });

  it("adds the Monday counts under Needs attention, next to broken sources", () => {
    const text = renderDigest(
      digest({ newlyBroken: [{ sourceId: "x", ownerName: "X", error: "http 403" }], weekly: { manual: 4, unconfigured: 1 } }),
      { appUrl: APP },
    )[0]!.text;
    expect(text).toContain(`• Weekly: 1 unconfigured · 4 manual sources — <a href="https://jobradar.example.com/sources#s-unconfigured">review</a>`);
    expect(text).toMatchSnapshot();
    // Not a reason to send on its own: with nothing else the model stays empty (the caller sends nothing).
    expect(digest({ weekly: { manual: 4, unconfigured: 1 } }).isEmpty).toBe(true);
  });

  it("renders review-only and broken-only digests", () => {
    expect(renderDigest(digest({ candidates: [cand({ id: "r", filter: "review", companyName: "Railway" })] }), { appUrl: APP })[0]!.text).toMatchSnapshot();
    expect(renderDigest(digest({ newlyBroken: [{ sourceId: "x", ownerName: "X", error: null }] }), { appUrl: APP })[0]!.text).toMatchSnapshot();
  });

  it("escapes every dynamic string, including hrefs", () => {
    const m = digest({ candidates: [cand({ companyName: "R&D <Co>", title: `"Senior" <Dev> & co`, url: "https://x.com/a?b=1&c=<2>", location: "Remote & <EU>" })] });
    const text = renderDigest(m, { appUrl: APP })[0]!.text;
    expect(text).toContain("<b>R&amp;D &lt;Co&gt;</b>");
    expect(text).toContain(`<a href="https://x.com/a?b=1&amp;c=&lt;2&gt;">&quot;Senior&quot; &lt;Dev&gt; &amp; co</a> — Remote &amp; &lt;EU&gt;`);
  });

  it("splits at company boundaries and keeps every job exactly once", () => {
    const candidates = Array.from({ length: 12 }, (_, c) =>
      Array.from({ length: 5 }, (_, j) => cand({ id: `c${c}j${j}`, companyName: `Company ${c}`, companyId: `c${c}`, title: `Engineer ${j} ${"x".repeat(40)}`, url: `https://x.com/${c}/${j}` })),
    ).flat();
    const msgs = renderDigest(digest({ candidates }), { appUrl: APP, max: 1000 });
    expect(msgs.length).toBeGreaterThan(1);
    for (const msg of msgs) {
      expect(msg.text.length).toBeLessThanOrEqual(1000);
      // Each message's companies are complete: no company's jobs span two messages.
      const companies = new Set(msg.jobIds.map((id) => id.split("j")[0]));
      for (const c of companies) expect(msg.jobIds.filter((id) => id.startsWith(`${c}j`))).toHaveLength(5);
    }
    expect(msgs.flatMap((m) => m.jobIds).sort()).toEqual(candidates.map((c) => c.id).sort());
    expect(msgs[0]!.text.startsWith("<b>Job Radar · 27 Nov</b>")).toBe(true);
    expect(msgs.at(-1)!.text).toContain("Open inbox");
  });

  it("splits one oversized company between job lines", () => {
    const candidates = Array.from({ length: 30 }, (_, j) => cand({ id: `j${j}`, companyName: "Huge", companyId: "h", title: `Engineer ${j} ${"y".repeat(60)}` }));
    const msgs = renderDigest(digest({ candidates }), { appUrl: APP, max: 800 });
    expect(msgs.length).toBeGreaterThan(2);
    for (const msg of msgs) expect(msg.text.length).toBeLessThanOrEqual(800);
    expect(msgs.flatMap((m) => m.jobIds)).toHaveLength(30);
  });

  it("puts lower-scored ids on the last message and counts them in the footer", () => {
    const m = digest({ scoring: { enabled: true, minScoreToNotify: 60 }, candidates: [cand({ id: "hi", score: 80 }), cand({ id: "lo", score: 20 })] });
    const msgs = renderDigest(m, { appUrl: APP });
    expect(msgs.at(-1)!.jobIds).toEqual(["hi", "lo"]);
    expect(msgs.at(-1)!.text).toContain("+1 lower-scored · ");
    expect(msgs.at(-1)!.text).toContain(" · 80");
  });
});

describe("renderFailure", () => {
  it("is short and escaped", () => {
    expect(renderFailure({ error: `connect <ECONNREFUSED> ${"x".repeat(400)}`, runUrl: "https://github.com/o/r/actions/runs/1", appUrl: APP })).toMatchSnapshot();
  });
});

describe("redactSecrets", () => {
  it("drops URL credentials and bot tokens", () => {
    expect(redactSecrets("connect to postgresql://postgres.ref:p4ss@aws-0.pooler.supabase.com:5432/postgres failed")).toBe(
      "connect to postgresql://***@aws-0.pooler.supabase.com:5432/postgres failed",
    );
    expect(redactSecrets("POST https://api.telegram.org/bot123:AA-bb_c/sendMessage")).toBe("POST https://api.telegram.org/bot<token>/sendMessage");
  });
});
