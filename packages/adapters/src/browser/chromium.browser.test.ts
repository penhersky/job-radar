// Real-Chromium smoke test. Not part of `pnpm test`; run with
//   pnpm --filter @job-radar/adapters test:browser
// after `playwright-core install --only-shell chromium` (CI: the browser-smoke job).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateExtraction } from "@job-radar/core";
import type { HttpClient } from "../http/client";
import { BrowserConfig } from "../generic/browserConfig";
import { silentLogger, type FetchContext } from "../types";
import { browser } from "./adapter";
import { createBrowserPool, type BrowserPool } from "./pool";

// The job list only exists after JavaScript runs (like most custom career pages).
const PAGE = `<!doctype html><html><body>
<img src="/logo.png"><ul id="jobs"></ul>
<script>
  setTimeout(() => {
    document.getElementById("jobs").innerHTML = [1, 2, 3, 4, 5]
      .map((i) => '<li data-job><a href="/careers/' + i + '"><h3>Software Engineer ' + i + '</h3></a><span>Remote</span></li>')
      .join("");
  }, 300);
</script></body></html>`;

let server: Server;
let base = "";
const hits: string[] = [];
let pool: BrowserPool;

beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(req.url ?? "");
    if (req.url === "/careers") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(PAGE);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  pool = createBrowserPool({ allowPrivateHosts: true });
});

afterAll(async () => {
  await pool?.close();
  await new Promise<void>((r) => server.close(() => r()));
});

const ctx = (p: BrowserPool): FetchContext => ({
  http: {} as HttpClient,
  browser: () => p.newPage(),
  log: silentLogger,
  signal: AbortSignal.timeout(60_000),
  searchTerms: [],
  maxJobs: 2000,
});

describe("browser adapter on real Chromium", () => {
  it("renders a JS-built job list, blocks images, passes validation", async () => {
    const config = BrowserConfig.parse({
      url: `${base}/careers`,
      waitForSelector: "li[data-job]",
      itemSelector: "li[data-job]",
      fields: { title: { selector: "h3" }, url: { selector: "a", attr: "href" }, location: { selector: "span" } },
    });
    const jobs = await browser.fetchJobs(config, ctx(pool));
    expect(jobs).toHaveLength(5);
    expect(jobs[0]).toMatchObject({ title: "Software Engineer 1", url: `${base}/careers/1`, location: "Remote" });
    expect(validateExtraction(jobs, { mode: "setup", maxJobs: 2000 }).ok).toBe(true);
    expect(hits).not.toContain("/logo.png");
    expect(pool.launched).toBe(true);
  }, 60_000);

  it("a pool that blocks private hosts can't reach localhost", async () => {
    const strict = createBrowserPool();
    try {
      const config = BrowserConfig.parse({
        url: `${base}/careers`,
        waitForSelector: "li",
        itemSelector: "li",
        fields: { title: {}, url: { attr: "href" } },
        timeoutMs: 5000,
      });
      await expect(browser.fetchJobs(config, ctx(strict))).rejects.toMatchObject({ kind: "http" });
    } finally {
      await strict.close();
    }
  }, 60_000);
});
