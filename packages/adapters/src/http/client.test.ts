import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SourceError } from "../errors";
import { createHttpClient, DEFAULT_USER_AGENT, parseRetryAfter } from "./client";

type Handler = (req: IncomingMessage, res: ServerResponse, hit: number) => void;

let server: Server;
let base: string;
let handler: Handler;
let hits: number;
let inFlight: number;
let maxInFlight: number;

beforeEach(async () => {
  hits = 0;
  inFlight = 0;
  maxInFlight = 0;
  handler = (_req, res) => res.end("{}");
  server = createServer((req, res) => {
    hits++;
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    res.on("close", () => inFlight--);
    handler(req, res, hits);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

/** A client whose backoff sleeps are recorded instead of waited. */
function testClient(overrides: Parameters<typeof createHttpClient>[0] = {}) {
  const sleeps: number[] = [];
  const client = createHttpClient({
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...overrides,
  });
  return { client, sleeps };
}

describe("http client (local server)", () => {
  it("sends the Job Radar User-Agent and parses JSON", async () => {
    let ua: string | undefined;
    handler = (req, res) => {
      ua = req.headers["user-agent"];
      json(res, 200, { jobs: [1, 2] });
    };
    const { client } = testClient();
    await expect(client.getJson(`${base}/x`)).resolves.toEqual({ jobs: [1, 2] });
    expect(ua).toBe(DEFAULT_USER_AGENT);
  });

  it("times out without retrying", async () => {
    handler = () => {
      /* never respond */
    };
    const { client, sleeps } = testClient({ timeoutMs: 400 });
    const err = await client.getJson(`${base}/slow`).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SourceError);
    expect((err as SourceError).kind).toBe("timeout");
    // Under heavy parallel load the timeout can fire before the server logs the hit; never more than one.
    expect(hits).toBeLessThanOrEqual(1);
    expect(sleeps).toEqual([]);
  });

  it("retries on 503 with 1 s then 3 s backoff and succeeds", async () => {
    handler = (_req, res, hit) => (hit < 3 ? json(res, 503, {}) : json(res, 200, { ok: true }));
    const { client, sleeps } = testClient();
    await expect(client.getJson(`${base}/flaky`)).resolves.toEqual({ ok: true });
    expect(hits).toBe(3);
    expect(sleeps).toEqual([1000, 3000]);
  });

  it("gives up after 2 retries on persistent 5xx", async () => {
    handler = (_req, res) => json(res, 502, {});
    const { client } = testClient();
    const err = (await client.getJson(`${base}/down`).catch((e: unknown) => e)) as SourceError;
    expect(err.kind).toBe("http");
    expect(err.status).toBe(502);
    expect(hits).toBe(3);
  });

  it("does not retry on 404", async () => {
    handler = (_req, res) => json(res, 404, {});
    const { client, sleeps } = testClient();
    const err = (await client.getJson(`${base}/missing`).catch((e: unknown) => e)) as SourceError;
    expect(err).toBeInstanceOf(SourceError);
    expect(err.status).toBe(404);
    expect(hits).toBe(1);
    expect(sleeps).toEqual([]);
  });

  it("maps 403 to a 'blocked' error", async () => {
    handler = (_req, res) => json(res, 403, {});
    const { client } = testClient();
    const err = (await client.getText(`${base}/cf`).catch((e: unknown) => e)) as SourceError;
    expect(err.kind).toBe("blocked");
  });

  it("honours Retry-After on 429", async () => {
    handler = (_req, res, hit) => (hit === 1 ? json(res, 429, {}, { "Retry-After": "2" }) : json(res, 200, []));
    const { client, sleeps } = testClient();
    await expect(client.getJson(`${base}/rl`)).resolves.toEqual([]);
    expect(sleeps).toEqual([2000]);
  });

  it("serializes requests to the same host (1 in flight)", async () => {
    handler = (_req, res) => setTimeout(() => json(res, 200, {}), 40);
    const { client } = testClient();
    await Promise.all([1, 2, 3, 4].map((i) => client.getJson(`${base}/p${i}`)));
    expect(hits).toBe(4);
    expect(maxInFlight).toBe(1);
  });

  it("reports invalid JSON as a parse error", async () => {
    handler = (_req, res) => res.end("<html>not json</html>");
    const { client } = testClient();
    const err = (await client.getJson(`${base}/html`).catch((e: unknown) => e)) as SourceError;
    expect(err.kind).toBe("parse");
  });

  it("posts JSON bodies", async () => {
    let received = "";
    let contentType: string | undefined;
    handler = (req, res) => {
      contentType = req.headers["content-type"];
      req.on("data", (c: Buffer) => (received += c.toString()));
      req.on("end", () => json(res, 200, { total: 0 }));
    };
    const { client } = testClient();
    await expect(client.postJson(`${base}/search`, { searchText: "node" })).resolves.toEqual({ total: 0 });
    expect(JSON.parse(received)).toEqual({ searchText: "node" });
    expect(contentType).toBe("application/json");
  });
});

describe("http client (fake fetch)", () => {
  it("runs different hosts in parallel but caps overall concurrency", async () => {
    let active = 0;
    let peak = 0;
    const fetchImpl = (async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 20));
      active--;
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const client = createHttpClient({ fetchImpl, maxConcurrency: 2 });
    await Promise.all(["a", "b", "c", "d", "e"].map((h) => client.getJson(`https://${h}.example/`)));
    expect(peak).toBe(2);
  });

  it("retries network errors", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      if (calls === 1) throw new TypeError("fetch failed");
      return new Response("[]", { status: 200 });
    }) as unknown as typeof fetch;
    const sleeps: number[] = [];
    const client = createHttpClient({ fetchImpl, sleep: async (ms) => void sleeps.push(ms) });
    await expect(client.getJson("https://x.example/")).resolves.toEqual([]);
    expect(calls).toBe(2);
    expect(sleeps).toEqual([1000]);
  });

  it("rejects non-http URLs", async () => {
    const client = createHttpClient();
    await expect(client.getText("file:///etc/passwd")).rejects.toMatchObject({ kind: "http" });
  });
});

describe("parseRetryAfter", () => {
  it("parses seconds and HTTP dates", () => {
    expect(parseRetryAfter("5")).toBe(5000);
    const now = Date.parse("2026-11-27T10:00:00Z");
    expect(parseRetryAfter("Fri, 27 Nov 2026 10:00:10 GMT", now)).toBe(10_000);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter("soon")).toBeUndefined();
  });
});
