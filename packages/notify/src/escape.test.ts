import { expect, it } from "vitest";
import { escapeHtml } from "./escape";

it("escapes Telegram HTML special characters", () => {
  expect(escapeHtml(`R&D <Senior> "Engineer"`)).toBe("R&amp;D &lt;Senior&gt; &quot;Engineer&quot;");
});
