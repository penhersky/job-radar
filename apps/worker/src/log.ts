import { pino, type Logger } from "pino";

/** JSON lines in CI, pretty locally (docs/pipeline.md → Logging). */
export function createLogger(level = process.env.LOG_LEVEL ?? "info"): Logger {
  const pretty = !process.env.CI && process.stdout.isTTY;
  return pino({
    level,
    base: undefined,
    ...(pretty
      ? { transport: { target: "pino-pretty", options: { colorize: true, translateTime: "SYS:HH:MM:ss", ignore: "pid,hostname" } } }
      : {}),
  });
}

export type { Logger };
