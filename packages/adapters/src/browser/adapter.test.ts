import { describe, expect, it } from "vitest";
import type { HttpClient } from "../http/client";
import { BrowserConfig } from "../generic/browserConfig";
import { silentLogger, type BrowserPage, type FetchContext } from "../types";
import { browser, SCROLL_SCRIPT } from "./adapter";

const config = BrowserConfig.parse({
  url: "https://acme.dev/careers",
  waitForSelector: "li.job",
  scrollToBottom: true,
  itemSelector: "li.job",
  fields: { title: { selector: "h3" }, url: { selector: "a", attr: "href" } },
  pagination: { nextSelector: "a.next", maxPages: 3 },
});

const listing = (n: number, next?: string) =>
  [1, 2].map((i) => `<li class="job"><a href="/careers/${n}-${i}"><h3>Engineer ${n}-${i}</h3></a></li>`).join("") +
  (next ? `<a class="next" href="${next}">next</a>` : "");

interface FakeOptions {
  pages?: Record<string, string>;
  status?: number;
  waitError?: Error;
  gotoError?: Error;
  hang?: boolean;
}

function fakePage(o: FakeOptions = {}) {
  const log: string[] = [];
  let current = "";
  let closed = false;
  // Like Playwright: closing the page rejects whatever is pending on it.
  let rejectPending: (e: Error) => void = () => {};
  const page: BrowserPage = {
    async goto(url) {
      log.push(`goto ${url}`);
      if (o.gotoError) throw o.gotoError;
      current = url;
      return { status: () => o.status ?? 200 };
    },
    async waitForSelector(sel) {
      log.push(`wait ${sel}`);
      if (o.hang) await new Promise((_, reject) => (rejectPending = reject));
      if (o.waitError) throw o.waitError;
      return null;
    },
    async evaluate(script) {
      log.push(script === SCROLL_SCRIPT ? "scroll" : "evaluate");
    },
    async content() {
      return o.pages?.[current] ?? "";
    },
    url: () => current,
    async close() {
      closed = true;
      rejectPending(new Error("Target page, context or browser has been closed"));
      log.push("close");
    },
  };
  return { page, log, isClosed: () => closed };
}

const ctx = (page?: BrowserPage, signal = AbortSignal.timeout(5000)): FetchContext => ({
  http: {} as HttpClient,
  browser: page ? async () => page : undefined,
  log: silentLogger,
  signal,
  searchTerms: [],
  maxJobs: 2000,
});

const timeoutError = () => Object.assign(new Error("Timeout 30000ms exceeded"), { name: "TimeoutError" });

describe("browser adapter", () => {
  it("renders, waits, scrolls, extracts and follows next pages; closes the page", async () => {
    const { page, log, isClosed } = fakePage({
      pages: {
        "https://acme.dev/careers": listing(1, "/careers?p=2"),
        "https://acme.dev/careers?p=2": listing(2),
      },
    });
    const jobs = await browser.fetchJobs(config, ctx(page));
    expect(jobs.map((j) => j.url)).toEqual([
      "https://acme.dev/careers/1-1",
      "https://acme.dev/careers/1-2",
      "https://acme.dev/careers/2-1",
      "https://acme.dev/careers/2-2",
    ]);
    expect(log).toEqual([
      "goto https://acme.dev/careers",
      "wait li.job",
      "scroll",
      "goto https://acme.dev/careers?p=2",
      "wait li.job",
      "scroll",
      "close",
    ]);
    expect(isClosed()).toBe(true);
  });

  it("needs a browser in the context", async () => {
    await expect(browser.fetchJobs(config, ctx())).rejects.toMatchObject({ kind: "schema" });
  });

  it("maps failures to source error kinds and still closes the page", async () => {
    const blocked = fakePage({ status: 403 });
    await expect(browser.fetchJobs(config, ctx(blocked.page))).rejects.toMatchObject({ kind: "blocked" });
    expect(blocked.isClosed()).toBe(true);

    await expect(browser.fetchJobs(config, ctx(fakePage({ status: 500 }).page))).rejects.toMatchObject({ kind: "http" });
    await expect(browser.fetchJobs(config, ctx(fakePage({ gotoError: timeoutError() }).page))).rejects.toMatchObject({ kind: "timeout" });
    await expect(browser.fetchJobs(config, ctx(fakePage({ gotoError: new Error("net::ERR_NAME_NOT_RESOLVED") }).page))).rejects.toMatchObject({
      kind: "http",
    });
    const missing = await browser.fetchJobs(config, ctx(fakePage({ waitError: timeoutError() }).page)).catch((e: unknown) => e);
    expect(missing).toMatchObject({ kind: "parse", message: expect.stringMatching(/"li\.job" did not appear/) });
  });

  it("the source budget closes the page and reports a timeout", async () => {
    const { page, isClosed } = fakePage({ hang: true });
    const ac = new AbortController();
    const run = browser.fetchJobs(config, ctx(page, ac.signal));
    setTimeout(() => ac.abort(), 20);
    await expect(run).rejects.toMatchObject({ kind: "timeout" });
    expect(isClosed()).toBe(true);
  });
});
