import { afterEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ email: null as string | null }));
vi.mock("@/lib/supabase/server", () => ({ getSessionEmail: async () => session.email }));

const { authorizeApiRequest, authorizeConfigRequest, secretMatches } = await import("./auth");

const req = (headers: Record<string, string> = {}) => new Request("http://localhost/api/jobs", { headers });

afterEach(() => {
  vi.unstubAllEnvs();
  session.email = null;
});

describe("authorizeApiRequest", () => {
  it("rejects anonymous and disallowed users, accepts allowed ones", async () => {
    vi.stubEnv("ALLOWED_EMAILS", "me@example.com");
    expect(await authorizeApiRequest()).toEqual({ ok: false, status: 401, error: "not signed in" });
    session.email = "intruder@example.com";
    expect(await authorizeApiRequest()).toEqual({ ok: false, status: 401, error: "account not allowed" });
    session.email = "Me@Example.com";
    expect(await authorizeApiRequest()).toEqual({ ok: true, email: "Me@Example.com" });
  });
});

describe("authorizeConfigRequest", () => {
  it("bearer token: 503 when unset, 401 when wrong, ok when right", async () => {
    vi.stubEnv("CONFIG_API_TOKEN", "");
    expect(await authorizeConfigRequest(req({ authorization: "Bearer x" }))).toMatchObject({ ok: false, status: 503 });
    vi.stubEnv("CONFIG_API_TOKEN", "t".repeat(40));
    expect(await authorizeConfigRequest(req({ authorization: "Bearer nope" }))).toMatchObject({ ok: false, status: 401 });
    expect(await authorizeConfigRequest(req({ authorization: "Basic abc" }))).toMatchObject({ ok: false, status: 401 });
    expect(await authorizeConfigRequest(req({ authorization: `Bearer ${"t".repeat(40)}` }))).toEqual({ ok: true, email: null });
  });

  it("no Authorization header: falls back to the session", async () => {
    vi.stubEnv("ALLOWED_EMAILS", "me@example.com");
    expect(await authorizeConfigRequest(req())).toMatchObject({ ok: false, status: 401 });
    session.email = "me@example.com";
    expect(await authorizeConfigRequest(req())).toMatchObject({ ok: true });
  });
});

describe("secretMatches", () => {
  it("compares exactly, for any lengths", () => {
    expect(secretMatches("abc", "abc")).toBe(true);
    expect(secretMatches("abc", "abcd")).toBe(false);
    expect(secretMatches("", "abc")).toBe(false);
  });
});
