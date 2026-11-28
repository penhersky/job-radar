import { Command, Option } from "commander";
import { digestPreviewCommand, telegramTestCommand } from "./commands/notify";
import { scanCommand, type ScanCliOptions } from "./commands/scan";
import { setConfigCommand } from "./commands/setConfig";
import { taskCommand } from "./commands/task";
import { seedCommand, sheetInspectCommand, type SheetTabOptions } from "./commands/sheet";
import { sourcesDetectCommand, sourcesTestCommand } from "./commands/sources";

/** Exit code for commands that exist but aren't built yet. */
export const EXIT_NOT_IMPLEMENTED = 2;

export class NotImplementedError extends Error {
  constructor(readonly milestone: string) {
    super(`not implemented (${milestone})`);
    this.name = "NotImplementedError";
  }
}

const notImplemented = (milestone: string) => () => {
  throw new NotImplementedError(milestone);
};

/**
 * Builds the CLI. Every command from CLAUDE.md → Commands is registered;
 * unbuilt ones throw NotImplementedError (exit 2).
 */
export function buildProgram(): Command {
  const program = new Command()
    .name("worker")
    .description("Job Radar worker: scans, UI-dispatched tasks, imports and source tools")
    .showHelpAfterError();

  program
    .command("scan")
    .description("Fetch all runnable sources, diff, filter, store and notify")
    .option("--source <id...>", "only these source ids")
    .option("--dry-run", "never write to the DB or send notifications", false)
    .option("--no-notify", "skip the Telegram digest")
    .option("--include-broken", "also run sources with status 'broken'", false)
    .addOption(
      new Option("--trigger <trigger>", "what started this run")
        .choices(["cron", "ui", "manual_gh", "local"])
        .default("local"),
    )
    .action(async (opts: ScanCliOptions) => {
      process.exitCode = await scanCommand(opts);
    });

  program
    .command("task")
    .description("Run a worker_tasks row (what .github/workflows/task.yml calls)")
    .argument("<taskId>", "worker_tasks.id (uuid)")
    .action(async (taskId: string) => {
      process.exitCode = await taskCommand(taskId);
    });

  const tabOptions = (cmd: Command) =>
    cmd
      .option("--companies-tab <name>", "Companies tab name", "Companies")
      .option("--resources-tab <name>", "Resources tab name", "Resources")
      .option("--applications-tab <name>", "Applications tab name", "Applications");

  tabOptions(
    program
      .command("sheet:inspect")
      .description("Print the tabs and headers of the downloaded Google Sheet (.xlsx) and how headers map to fields")
      .requiredOption("--file <path>", "path to the .xlsx export"),
  ).action(async (opts: { file: string } & SheetTabOptions) => {
    process.exitCode = await sheetInspectCommand(opts);
  });

  tabOptions(
    program
      .command("seed")
      .description("Seed the DB (`pnpm db:seed`): settings defaults, plus Companies/Resources/Applications from the sheet when --file is given. Idempotent.")
      .option("--file <path>", "the sheet as .xlsx (File → Download → Microsoft Excel)")
      .option("--dry-run", "run everything and roll it back; prints exactly what would change", false),
  ).action(async (opts: { file?: string; dryRun: boolean } & SheetTabOptions) => {
    process.exitCode = await seedCommand(opts);
  });

  program
    .command("sources:detect")
    .description("Detect ATS adapters for unconfigured sources")
    .option("--source <id>", "only this source")
    .option("--write", "save detected configs", false)
    .action(async (opts: { source?: string; write: boolean }) => {
      process.exitCode = await sourcesDetectCommand(opts);
    });

  program
    .command("sources:test")
    .description("Run a source's current config and print the jobs with filter results (no writes)")
    .argument("<id>", "source id")
    .action(async (id: string) => {
      process.exitCode = await sourcesTestCommand(id);
    });

  program
    .command("sources:set-config")
    .description("Import an externally generated config (envelope JSON), preview it, then save")
    .argument("<id>", "source id")
    .requiredOption("--file <path>", "path to the config envelope JSON")
    .option("--yes", "save without asking if validation passes", false)
    .action(async (id: string, opts: { file: string; yes: boolean }) => {
      process.exitCode = await setConfigCommand(id, opts);
    });

  program
    .command("telegram:test")
    .description("Send a test message (checks TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID)")
    .action(async () => {
      process.exitCode = await telegramTestCommand();
    });

  program
    .command("digest:preview")
    .description("Print the digest the next scan would send for the current candidates (read-only)")
    .action(async () => {
      process.exitCode = await digestPreviewCommand();
    });

  program
    .command("sources:setup")
    .description("AI setup for a source (deferred)")
    .argument("<id>", "source id")
    .option("--yes", "save without asking", false)
    .action(notImplemented("M6"));

  program
    .command("sources:repair")
    .description("AI repair for a broken source (deferred)")
    .argument("<id>", "source id")
    .option("--yes", "save without asking", false)
    .action(notImplemented("M6"));

  program.command("eval:score").description("Scoring eval on labelled jobs (deferred)").action(notImplemented("M6"));

  return program;
}
