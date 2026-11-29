import { EnvError, parseEnv, TelegramEnvSchema } from "@job-radar/config";
import { createTelegramSender } from "@job-radar/notify";
import { reply, route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const TEST_MESSAGE = "<b>Job Radar</b>\nTest message ✓";

/**
 * Settings → "Send test message". Sends straight from the web app (TELEGRAM_* in its env), with one
 * attempt and a 7 s timeout so it fits the inline budget. 503 when the env isn't set, 502 when
 * Telegram refuses (the bot token is never in the message).
 */
export const POST = route({}, async () => {
  let env;
  try {
    env = parseEnv(TelegramEnvSchema, process.env);
  } catch (e) {
    if (e instanceof EnvError) return reply(503, { error: "TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID are not set for the web app" });
    throw e;
  }
  const sender = createTelegramSender({ token: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID, timeoutMs: 7000, maxRetries: 0, maxRateLimitRetries: 0 });
  try {
    await sender.send(TEST_MESSAGE);
  } catch (e) {
    if (e instanceof Error) return reply(502, { error: `Telegram: ${e.message}` });
    throw e;
  }
  return { ok: true };
});
