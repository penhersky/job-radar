import { z } from "zod";
import { HtmlConfig } from "./html";

/**
 * `browser` adapter config (docs/adapters.md → browser): the html config plus rendering options.
 * Pure zod in the main entry, so the web app can validate it and publish its JSON Schema; the
 * adapter itself lives behind `@job-radar/adapters/browser` (worker only).
 */
export const BrowserConfig = HtmlConfig.extend({
  /** Wait for this before extracting; usually the same as itemSelector. */
  waitForSelector: z.string().min(1),
  /** Scroll to the bottom once, for lazy-loaded lists. */
  scrollToBottom: z.boolean().optional(),
  timeoutMs: z.number().int().min(1000).max(90_000).default(30_000),
});
export type BrowserConfig = z.infer<typeof BrowserConfig>;
