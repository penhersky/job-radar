import type { Browser, BrowserContext, Route } from "playwright-core";
import { DEFAULT_USER_AGENT } from "../http/client";
import { isPrivateHost } from "../safety";
import { silentLogger, type BrowserPage, type Logger } from "../types";

/** Resource types never fetched (docs/adapters.md → browser). */
const BLOCKED_TYPES = new Set(["image", "font", "media"]);

export interface BrowserPool {
  /** A fresh page in its own context; `close()` on it closes the context. Launches Chromium on first use. */
  newPage(): Promise<BrowserPage>;
  /** Close Chromium if it was launched. Safe to call more than once. */
  close(): Promise<void>;
  readonly launched: boolean;
}

export interface BrowserPoolOptions {
  log?: Logger;
  userAgent?: string;
  /** Tests only: let pages load from localhost. */
  allowPrivateHosts?: boolean;
  /** Replace the Chromium launch (tests). */
  launch?: () => Promise<Browser>;
}

async function launchChromium(): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  try {
    return await chromium.launch({ headless: true });
  } catch (e) {
    const msg = (e as Error).message;
    if (/Executable doesn't exist|browserType\.launch/i.test(msg)) {
      throw new Error(
        `Chromium is not installed for playwright-core: run "pnpm --filter @job-radar/adapters exec playwright-core install --only-shell chromium" (${msg.split("\n")[0]})`,
        { cause: e },
      );
    }
    throw e;
  }
}

function blockedRequest(url: string, type: string, allowPrivateHosts: boolean): boolean {
  if (BLOCKED_TYPES.has(type)) return true;
  if (allowPrivateHosts) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false; // data:, blob:
    return isPrivateHost(u.hostname);
  } catch {
    return true;
  }
}

/**
 * One Chromium per run, launched lazily; a new context per source with the polite UA, images,
 * fonts and media blocked, and no requests to IP-literal or private hosts.
 */
export function createBrowserPool(opts: BrowserPoolOptions = {}): BrowserPool {
  const log = opts.log ?? silentLogger;
  const launch = opts.launch ?? launchChromium;
  let browser: Promise<Browser> | null = null;
  let closed = false;

  const getBrowser = () => {
    if (closed) throw new Error("browser pool is closed");
    if (!browser) {
      log.info({}, "launching chromium");
      browser = launch();
      browser.catch(() => {
        browser = null; // let a later source retry the launch
      });
    }
    return browser;
  };

  return {
    get launched() {
      return browser !== null;
    },
    async newPage() {
      const b = await getBrowser();
      const context: BrowserContext = await b.newContext({
        userAgent: opts.userAgent ?? DEFAULT_USER_AGENT,
        serviceWorkers: "block",
      });
      await context.route("**/*", (route: Route) => {
        const req = route.request();
        return blockedRequest(req.url(), req.resourceType(), opts.allowPrivateHosts === true) ? route.abort() : route.continue();
      });
      const page = await context.newPage();
      return {
        goto: (url, o) => page.goto(url, o),
        waitForSelector: (selector, o) => page.waitForSelector(selector, o),
        evaluate: (script) => page.evaluate(script),
        content: () => page.content(),
        url: () => page.url(),
        close: () => context.close().catch(() => {}),
      };
    },
    async close() {
      closed = true;
      const b = browser;
      browser = null;
      if (b) await (await b.catch(() => null))?.close().catch(() => {});
    },
  };
}
