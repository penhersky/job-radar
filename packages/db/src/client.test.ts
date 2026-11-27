import { describe, expect, it } from "vitest";
import { closeDb, createWorkerDb } from "./client";
import { pingDb } from "./repos/health";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("db client (TEST_DATABASE_URL)", () => {
  it("pings the database", async () => {
    const db = createWorkerDb(url!, { max: 1 });
    try {
      await expect(pingDb(db)).resolves.toMatchObject({ ok: true });
    } finally {
      await closeDb(db);
    }
  });
});

describe("db client (no network)", () => {
  it("creates a client lazily without connecting", async () => {
    const db = createWorkerDb("postgresql://u:p@127.0.0.1:1/none", { max: 1 });
    expect(db).toBeDefined();
    await closeDb(db);
  });
});
