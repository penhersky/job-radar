import { describe, expect, it } from "vitest";
import { createTelegramSender, TelegramError } from "./telegram";

const TOKEN = "123456:SECRET-token";

function fakeFetch(responses: (Response | Error)[]) {
  const calls: { url: string; body: unknown }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body)) });
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  return { f, calls };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("createTelegramSender", () => {
  it("posts HTML without link previews", async () => {
    const { f, calls } = fakeFetch([json(200, { ok: true, result: {} })]);
    await createTelegramSender({ token: TOKEN, chatId: "42", fetch: f }).send("<b>hi</b>");
    expect(calls[0]!.url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(calls[0]!.body).toEqual({ chat_id: "42", text: "<b>hi</b>", parse_mode: "HTML", disable_web_page_preview: true });
  });

  it("waits retry_after on 429, then succeeds", async () => {
    const slept: number[] = [];
    const { f, calls } = fakeFetch([
      json(429, { ok: false, error_code: 429, description: "Too Many Requests: retry after 3", parameters: { retry_after: 3 } }),
      json(200, { ok: true }),
    ]);
    await createTelegramSender({ token: TOKEN, chatId: "42", fetch: f, sleep: async (ms) => void slept.push(ms) }).send("x");
    expect(calls).toHaveLength(2);
    expect(slept).toEqual([3000]);
  });

  it("retries 5xx and network errors with backoff", async () => {
    const slept: number[] = [];
    const { f } = fakeFetch([new TypeError("fetch failed"), json(502, { ok: false }), json(200, { ok: true })]);
    await createTelegramSender({ token: TOKEN, chatId: "42", fetch: f, sleep: async (ms) => void slept.push(ms) }).send("x");
    expect(slept).toEqual([1000, 2000]);
  });

  it("fails on 401 without leaking the token", async () => {
    const { f, calls } = fakeFetch([json(401, { ok: false, error_code: 401, description: "Unauthorized" })]);
    const err = await createTelegramSender({ token: TOKEN, chatId: "42", fetch: f, sleep: async () => {} })
      .send("x")
      .catch((e: unknown) => e);
    expect(calls).toHaveLength(1);
    expect(err).toBeInstanceOf(TelegramError);
    expect((err as TelegramError).errorCode).toBe(401);
    expect((err as Error).message).toBe("telegram 401: Unauthorized");
  });

  it("scrubs the token from network error messages", async () => {
    const boom = () => new Error(`request to https://api.telegram.org/bot${TOKEN}/sendMessage failed`);
    const { f } = fakeFetch([boom(), boom(), boom()]);
    const err = (await createTelegramSender({ token: TOKEN, chatId: "42", fetch: f, sleep: async () => {} })
      .send("x")
      .catch((e: unknown) => e)) as Error;
    expect(err.message).not.toContain("SECRET");
    expect(err.message).toContain("bot<token>");
  });

  it("gives up after the 429 retry limit", async () => {
    const r429 = () => json(429, { ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 1 } });
    const { f, calls } = fakeFetch([r429(), r429(), r429(), r429()]);
    await expect(createTelegramSender({ token: TOKEN, chatId: "42", fetch: f, sleep: async () => {} }).send("x")).rejects.toThrow("telegram 429");
    expect(calls).toHaveLength(4);
  });
});
