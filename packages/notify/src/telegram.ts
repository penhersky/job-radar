import { z } from "zod";

/** Anything that can deliver one HTML message (the Telegram sender, or a fake in tests). */
export interface Notifier {
  send(text: string): Promise<void>;
}

/** A failed send. Never contains the bot token (it's part of the API URL). */
export class TelegramError extends Error {
  constructor(
    message: string,
    readonly errorCode: number | null,
  ) {
    super(message);
    this.name = "TelegramError";
  }
}

const ResponseSchema = z.object({
  ok: z.boolean(),
  error_code: z.number().optional(),
  description: z.string().optional(),
  parameters: z.object({ retry_after: z.number().optional() }).optional(),
});

export interface TelegramSenderOptions {
  token: string;
  chatId: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  /** Retries after a 429 (waits `retry_after`). */
  maxRateLimitRetries?: number;
  /** Retries after a network error or 5xx, with backoff. */
  maxRetries?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createTelegramSender(o: TelegramSenderOptions): Notifier {
  const doFetch = o.fetch ?? fetch;
  const sleep = o.sleep ?? defaultSleep;
  const url = `https://api.telegram.org/bot${o.token}/sendMessage`;
  const scrub = (s: string) => (o.token ? s.split(o.token).join("<token>") : s);

  return {
    async send(text: string): Promise<void> {
      let rateLimited = 0;
      let failures = 0;
      for (;;) {
        let status: number;
        let body: unknown;
        try {
          const res = await doFetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ chat_id: o.chatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
            signal: AbortSignal.timeout(o.timeoutMs ?? 20_000),
          });
          status = res.status;
          body = await res.json().catch(() => null);
        } catch (e) {
          if (failures++ < (o.maxRetries ?? 2)) {
            await sleep(1000 * 2 ** (failures - 1));
            continue;
          }
          throw new TelegramError(`telegram network error: ${scrub((e as Error).message)}`, null);
        }

        const parsed = ResponseSchema.safeParse(body);
        if (parsed.success && parsed.data.ok) return;
        const data = parsed.success ? parsed.data : null;
        const code = data?.error_code ?? status;
        const description = scrub(data?.description ?? `http ${status}`);

        if (code === 429 && rateLimited++ < (o.maxRateLimitRetries ?? 3)) {
          await sleep(Math.min(data?.parameters?.retry_after ?? 1, 60) * 1000);
          continue;
        }
        if (status >= 500 && failures++ < (o.maxRetries ?? 2)) {
          await sleep(1000 * 2 ** (failures - 1));
          continue;
        }
        throw new TelegramError(`telegram ${code}: ${description}`, code);
      }
    },
  };
}
