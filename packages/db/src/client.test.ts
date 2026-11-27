import { describe, expect, it } from "vitest";
import { closeDb, createWorkerDb, sanitizeDatabaseUrl } from "./client";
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
  it("strips Prisma-only params such as pgbouncer=true", () => {
    expect(sanitizeDatabaseUrl("postgresql://u:p@h.pooler.supabase.com:6543/postgres?pgbouncer=true")).toBe(
      "postgresql://u:p@h.pooler.supabase.com:6543/postgres",
    );
    expect(sanitizeDatabaseUrl("postgresql://u:p@h:5432/db?sslmode=require&pgbouncer=true")).toBe(
      "postgresql://u:p@h:5432/db?sslmode=require",
    );
  });

  it("creates a client lazily without connecting", async () => {
    const db = createWorkerDb("postgresql://u:p@127.0.0.1:1/none", { max: 1 });
    expect(db).toBeDefined();
    await closeDb(db);
  });
});
