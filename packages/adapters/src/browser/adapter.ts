import type { RawJob } from "@job-radar/core";
import { SourceError } from "../errors";
import { BrowserConfig } from "../generic/browserConfig";
import { extractHtml, isSameSite } from "../generic/html";
import type { Adapter, BrowserPage } from "../types";

/** Scroll until the page height stops growing (lazy-loaded lists); at most ~8 s. */
export const SCROLL_SCRIPT = `(async () => {
  let last = -1;
  for (let i = 0; i < 20; i++) {
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise((r) => setTimeout(r, 400));
    const h = document.body.scrollHeight;
    if (h === last) break;
    last = h;
  }
})()`;

const isTimeout = (e: unknown) => (e as Error)?.name === "TimeoutError" || /timeout/i.test((e as Error)?.message ?? "");

async function load(page: BrowserPage, url: string, config: BrowserConfig): Promise<void> {
  let res: { status(): number } | null;
  try {
    res = await page.goto(url, { timeout: config.timeoutMs, waitUntil: "domcontentloaded" });
  } catch (e) {
    if (isTimeout(e)) throw new SourceError("timeout", `page did not load within ${config.timeoutMs} ms: ${url}`, { url, cause: e });
    throw new SourceError("http", `navigation failed: ${(e as Error).message.split("\n")[0]} (${url})`, { url, cause: e });
  }
  const status = res?.status() ?? 200;
  if (status >= 400) {
    const kind = status === 401 || status === 403 || status === 451 || status === 429 ? "blocked" : "http";
    throw new SourceError(kind, `HTTP ${status} from ${url}`, { status, url });
  }
  try {
    await page.waitForSelector(config.waitForSelector, { timeout: config.timeoutMs, state: "attached" });
  } catch (e) {
    if (isTimeout(e)) {
      throw new SourceError("parse", `"${config.waitForSelector}" did not appear within ${config.timeoutMs} ms on ${url}`, { url, cause: e });
    }
    throw new SourceError("schema", `invalid waitForSelector "${config.waitForSelector}": ${(e as Error).message.split("\n")[0]}`, { cause: e });
  }
  if (config.scrollToBottom) await page.evaluate(SCROLL_SCRIPT);
}

/**
 * Render with Chromium, wait for `waitForSelector`, optionally scroll, then run the html
 * extraction on the rendered DOM (docs/adapters.md → browser). Needs `ctx.browser` (worker only).
 */
export const browser: Adapter<BrowserConfig> = {
  type: "browser",
  configSchema: BrowserConfig,
  async fetchJobs(config, ctx) {
    if (!ctx.browser) throw new SourceError("schema", "browser configs run only in the worker (no browser in this context)");
    if (ctx.signal.aborted) throw new SourceError("timeout", "aborted before the browser started");
    const page = await ctx.browser();
    // The source budget (ctx.signal) closes the page, which interrupts whatever is pending.
    const onAbort = () => void page.close();
    ctx.signal.addEventListener("abort", onAbort, { once: true });
    try {
      const jobs: RawJob[] = [];
      const visited = new Set<string>();
      let url: string | undefined = config.url;
      const maxPages = config.pagination?.maxPages ?? 1;
      for (let n = 0; url && n < maxPages && jobs.length < ctx.maxJobs; n++) {
        visited.add(url);
        await load(page, url, config);
        const current = page.url() || url;
        const r = extractHtml(await page.content(), config, current);
        jobs.push(...r.jobs);
        url = r.next && !visited.has(r.next) && isSameSite(r.next, config.url) ? r.next : undefined;
      }
      return jobs.slice(0, ctx.maxJobs);
    } catch (e) {
      if (ctx.signal.aborted) throw new SourceError("timeout", `browser source budget exceeded (${config.url})`, { cause: e });
      throw e;
    } finally {
      ctx.signal.removeEventListener("abort", onAbort);
      await page.close();
    }
  },
};
