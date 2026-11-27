import { describe, expect, it } from "vitest";
import { EnvError, parseEnv, WorkerDbEnvSchema, WorkerEnvSchema, ConfigApiEnvSchema } from "./env";

describe("parseEnv", () => {
  it("names every missing variable", () => {
    try {
      parseEnv(WorkerEnvSchema, {});
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(EnvError);
      const err = e as EnvError;
      expect(err.message).toContain("DATABASE_URL_SESSION");
      expect(err.message).toContain("TELEGRAM_BOT_TOKEN");
      expect(err.variables).toEqual(expect.arrayContaining(["DATABASE_URL_SESSION", "APP_URL"]));
    }
  });

  it("reports invalid values separately from missing ones", () => {
    expect(() => parseEnv(WorkerDbEnvSchema, { DATABASE_URL_SESSION: "mysql://x" })).toThrow(
      /Invalid:\n {2}- DATABASE_URL_SESSION: must be a postgres/,
    );
  });

  it("parses a valid worker env and applies defaults", () => {
    const env = parseEnv(WorkerEnvSchema, {
      DATABASE_URL_SESSION: "postgresql://u:p@host:5432/postgres",
      TELEGRAM_BOT_TOKEN: "t",
      TELEGRAM_CHAT_ID: "1",
      APP_URL: "http://localhost:3000",
    });
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.AUTO_REPAIR).toBe(false);
    expect(env.LLM_PROVIDER).toBeUndefined();
  });

  it("treats an empty CONFIG_API_TOKEN as disabled", () => {
    expect(parseEnv(ConfigApiEnvSchema, { CONFIG_API_TOKEN: "" }).CONFIG_API_TOKEN).toBeUndefined();
    expect(() => parseEnv(ConfigApiEnvSchema, { CONFIG_API_TOKEN: "short" })).toThrow(/CONFIG_API_TOKEN/);
  });
});
