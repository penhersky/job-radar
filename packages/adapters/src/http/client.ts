import { SourceError } from "../errors";
import { KeyedLimiter, Semaphore } from "./limiter";

export const DEFAULT_USER_AGENT = "JobRadar/0.1 (+personal job search)";

export interface HttpClientOptions {
  userAgent?: string;
  /** Per attempt. Default 20 s. Timeouts are not retried (keeps the per-source budget bounded). */
  timeoutMs?: number;
  /** Retries for network errors, 429 and 5xx. Default 2. */
  retries?: number;
  /** Wait before retry n (last value repeats). Default [1000, 3000]. */
  backoffMs?: readonly number[];
  /** Upper bound for a server-sent Retry-After. Default 30 s. */
  maxRetryAfterMs?: number;
  /** Requests in flight overall. Default 4. */
  maxConcurrency?: number;
  /** Requests in flight per host. Default 1. */
  perHostConcurrency?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface HttpRequest {
  method?: "GET" | "POST" | "HEAD";
  headers?: Record<string, string>;
  /** Raw body. Use `json` for JSON bodies. */
  body?: string;
  /** Serialized with JSON.stringify; sets Content-Type. */
  json?: unknown;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface HttpResponse {
  url: string;
  status: number;
  ok: boolean;
  headers: Headers;
  text: string;
  attempts: number;
}

export interface HttpClient {
  /** Resolves for any final HTTP status; throws SourceError only on network errors/timeouts. */
  request(url: string, init?: HttpRequest): Promise<HttpResponse>;
  /** Throws SourceError on non-2xx. */
  getText(url: string, init?: HttpRequest): Promise<string>;
  /** Throws SourceError on non-2xx or invalid JSON. */
  getJson<T = unknown>(url: string, init?: HttpRequest): Promise<T>;
  /** POST a JSON body, parse a JSON response. */
  postJson<T = unknown>(url: string, body: unknown, init?: Omit<HttpRequest, "json" | "body" | "method">): Promise<T>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Parse Retry-After (delta-seconds or HTTP-date) into ms, or undefined. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function statusErrorKind(status: number): "blocked" | "http" {
  return status === 401 || status === 403 || status === 451 ? "blocked" : "http";
}

export function createHttpClient(opts: HttpClientOptions = {}): HttpClient {
  const userAgent = opts.userAgent ?? DEFAULT_USER_AGENT;
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const retries = opts.retries ?? 2;
  const backoff = opts.backoffMs?.length ? opts.backoffMs : [1000, 3000];
  const maxRetryAfterMs = opts.maxRetryAfterMs ?? 30_000;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const global = new Semaphore(opts.maxConcurrency ?? 4);
  const perHost = new KeyedLimiter(opts.perHostConcurrency ?? 1);

  async function attempt(url: URL, init: HttpRequest): Promise<Omit<HttpResponse, "attempts">> {
    const headers = new Headers(init.headers);
    headers.set("User-Agent", userAgent);
    if (!headers.has("Accept")) headers.set("Accept", "application/json, text/html;q=0.9, */*;q=0.8");
    let body = init.body;
    if (init.json !== undefined) {
      body = JSON.stringify(init.json);
      if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    }

    const timeout = AbortSignal.timeout(init.timeoutMs ?? timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;

    try {
      const res = await fetchImpl(url, {
        method: init.method ?? (body === undefined ? "GET" : "POST"),
        headers,
        body,
        signal,
        redirect: "follow",
      });
      const text = await res.text();
      return { url: res.url || url.href, status: res.status, ok: res.ok, headers: res.headers, text };
    } catch (err) {
      if (init.signal?.aborted) {
        throw new SourceError("timeout", `aborted: ${url.href}`, { url: url.href, cause: err });
      }
      if (timeout.aborted) {
        throw new SourceError("timeout", `timed out after ${init.timeoutMs ?? timeoutMs} ms: ${url.href}`, {
          url: url.href,
          cause: err,
        });
      }
      throw new SourceError("http", `network error: ${(err as Error).message} (${url.href})`, {
        url: url.href,
        cause: err,
      });
    }
  }

  async function request(rawUrl: string, init: HttpRequest = {}): Promise<HttpResponse> {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new SourceError("http", `invalid URL: ${rawUrl}`, { url: rawUrl });
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new SourceError("http", `unsupported protocol: ${url.protocol}`, { url: rawUrl });
    }

    for (let n = 0; ; n++) {
      let result: Omit<HttpResponse, "attempts">;
      try {
        // Host slot first, then a global slot, so we never hold a global slot while queued on a host.
        result = await perHost.run(url.host, () => global.run(() => attempt(url, init)));
      } catch (err) {
        const retryable = err instanceof SourceError && err.kind === "http" && !init.signal?.aborted;
        if (!retryable || n >= retries) throw err;
        await sleep(backoff[Math.min(n, backoff.length - 1)]!);
        continue;
      }

      if (isRetryableStatus(result.status) && n < retries) {
        const fallback = backoff[Math.min(n, backoff.length - 1)]!;
        const retryAfter =
          result.status === 429 ? parseRetryAfter(result.headers.get("retry-after")) : undefined;
        await sleep(Math.min(retryAfter ?? fallback, maxRetryAfterMs));
        continue;
      }
      return { ...result, attempts: n + 1 };
    }
  }

  function ensureOk(res: HttpResponse): HttpResponse {
    if (res.ok) return res;
    throw new SourceError(statusErrorKind(res.status), `HTTP ${res.status} from ${res.url}`, {
      status: res.status,
      url: res.url,
    });
  }

  function parseJson<T>(res: HttpResponse): T {
    try {
      return JSON.parse(res.text) as T;
    } catch (err) {
      throw new SourceError("parse", `invalid JSON from ${res.url}`, { url: res.url, cause: err });
    }
  }

  return {
    request,
    async getText(url, init) {
      return ensureOk(await request(url, init)).text;
    },
    async getJson<T>(url: string, init?: HttpRequest) {
      return parseJson<T>(ensureOk(await request(url, { ...init, headers: { Accept: "application/json", ...init?.headers } })));
    },
    async postJson<T>(url: string, body: unknown, init?: Omit<HttpRequest, "json" | "body" | "method">) {
      const res = await request(url, {
        ...init,
        method: "POST",
        json: body,
        headers: { Accept: "application/json", ...init?.headers },
      });
      return parseJson<T>(ensureOk(res));
    },
  };
}
