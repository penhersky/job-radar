import { getProfile } from "@job-radar/db";
import { createTelegramSender } from "@job-radar/notify";
import { withWorker } from "../context";
import { appUrlOrLocal, notifyEnv } from "../env";
import { renderCurrentDigest } from "../scan/digest";

/** `telegram:test`: send one message to check TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID. */
export async function telegramTestCommand(): Promise<number> {
  const env = notifyEnv();
  const sender = createTelegramSender({ token: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID });
  try {
    await sender.send("<b>Job Radar</b>\nTest message ✓");
    console.log("sent");
    return 0;
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
}

/** `digest:preview`: print the digest the next scan would send for the current candidates. Read-only. */
export async function digestPreviewCommand(): Promise<number> {
  const appUrl = appUrlOrLocal();
  return withWorker(async ({ db }) => {
    const profile = await getProfile(db);
    const { messages } = await renderCurrentDigest(db, { profile, newlyBroken: [], now: new Date(), appUrl });
    if (messages.length === 0) console.log("nothing to send");
    messages.forEach((m, i) =>
      console.log(`--- message ${i + 1}/${messages.length} (${m.text.length} chars, ${m.jobIds.length} jobs) ---\n${m.text}\n`),
    );
    return 0;
  });
}
