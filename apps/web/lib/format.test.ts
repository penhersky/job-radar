import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatDuration, formatRelative, hostOf, scoreTone, shortSize } from "./format";
import { formatNextScan, nextScheduledScan } from "./schedule";

const NOW = new Date("2026-11-28T10:00:00Z");

describe("format", () => {
  it("dates in Kyiv", () => {
    expect(formatDateTime("2026-11-27T05:23:00Z")).toBe("27 Nov 2026, 07:23");
    expect(formatDate("2026-11-01")).toBe("1 Nov 2026");
  });

  it("relative times", () => {
    expect(formatRelative(new Date(NOW.getTime() - 2 * 3_600_000), NOW)).toBe("2 hours ago");
    expect(formatRelative(new Date(NOW.getTime() - 10_000), NOW)).toBe("just now");
    expect(formatRelative(new Date(NOW.getTime() + 5 * 60_000), NOW)).toBe("in 5 minutes");
    expect(formatRelative(new Date(NOW.getTime() - 86_400_000), NOW)).toBe("yesterday");
  });

  it("durations, score tones, sizes, hosts", () => {
    expect(formatDuration(65_000)).toBe("1 m 05 s");
    expect(formatDuration(4_200)).toBe("4 s");
    expect([scoreTone(80), scoreTone(60), scoreTone(10), scoreTone(null)]).toEqual(["good", "ok", "low", "none"]);
    expect(shortSize("Medium (40-100)")).toBe("Medium");
    expect(hostOf("https://www.railway.com/careers")).toBe("railway.com");
  });
});

describe("schedule", () => {
  it("next scan is 05:23 UTC today or tomorrow, shown in Kyiv", () => {
    expect(nextScheduledScan(new Date("2026-11-28T04:00:00Z")).toISOString()).toBe("2026-11-28T05:23:00.000Z");
    expect(nextScheduledScan(NOW).toISOString()).toBe("2026-11-29T05:23:00.000Z");
    expect(formatNextScan(new Date("2026-11-28T04:00:00Z"))).toBe("07:23");
    expect(formatNextScan(NOW)).toBe("tomorrow 07:23");
  });
});
