import { finishTask, getTask, markTaskRunning } from "@job-radar/db";
import { createTelegramSender } from "@job-radar/notify";
import { TelegramEnvSchema } from "@job-radar/config";
import { withWorker } from "../context";
import { appUrlOrLocal, githubRunUrl, workerEnv } from "../env";
import { createTaskLogger } from "../tasks/taskLog";
import { runTask } from "../tasks/runTask";

/**
 * `pnpm worker task <id>` (what .github/workflows/task.yml runs): mark the task running with the
 * GitHub run link, run it with its log mirrored into worker_tasks.log, then record the outcome.
 * Exit code: 0 succeeded/cancelled, 1 failed or not runnable.
 */
export async function taskCommand(taskId: string): Promise<number> {
  // Telegram is optional for tasks: a UI-started scan sends the digest only when the secrets are set.
  workerEnv(TelegramEnvSchema.partial()); // loads the repo-root .env locally
  const tg = TelegramEnvSchema.safeParse(process.env);
  const appUrl = appUrlOrLocal();
  const notifier = tg.success ? createTelegramSender({ token: tg.data.TELEGRAM_BOT_TOKEN, chatId: tg.data.TELEGRAM_CHAT_ID }) : undefined;

  return withWorker(async ({ db, log }) => {
    const task = await getTask(db, taskId);
    if (!task) {
      console.error(`unknown task: ${taskId}`);
      return 1;
    }
    if (!(await markTaskRunning(db, task.id, githubRunUrl() ?? null, new Date()))) {
      console.error(`task ${task.id} is ${task.status}, not queued; nothing to do`);
      return 1;
    }
    const tlog = createTaskLogger(db, task.id, log);
    tlog.info(`started ${task.type} task${githubRunUrl() ? ` (${githubRunUrl()})` : ""}`);
    if (!notifier && task.type === "scan") tlog.warn("TELEGRAM_* not set: the digest will be skipped");
    try {
      const outcome = await runTask(task, { db, log: tlog, notifier, appUrl });
      tlog.info(`${task.type} ${outcome.status}${outcome.error ? `: ${outcome.error}` : ""}`);
      await tlog.close();
      await finishTask(db, task.id, { ...outcome, now: new Date() });
      return outcome.status === "failed" ? 1 : 0;
    } catch (e) {
      const error = (e as Error)?.message ?? String(e);
      tlog.warn(`failed: ${error}`);
      await tlog.close();
      await finishTask(db, task.id, { status: "failed", error, now: new Date() });
      return 1;
    }
  });
}
