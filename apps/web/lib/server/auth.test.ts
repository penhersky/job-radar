import { afterEach, describe, expect, it, vi } from "vitest";
import { PASSKEY_HEADER } from "@/lib/api/passkey-header";
import { authorizeApiRequest, passkeyMatches } from "./auth";

const req = (key?: string) => new Request("http://localhost/api/jobs", { headers: key === undefined ? {} : { [PASSKEY_HEADER]: key } });

afterEach(() => vi.unstubAllEnvs());

describe("authorizeApiRequest", () => {
  it("with APP_PASSKEY set: requires the exact passkey header", () => {
    vi.stubEnv("APP_PASSKEY", "correct-horse-battery-staple");
    expect(authorizeApiRequest(req())).toEqual({ ok: false, status: 401, error: "passkey required" });
    expect(authorizeApiRequest(req("wrong"))).toEqual({ ok: false, status: 401, error: "invalid passkey" });
    expect(authorizeApiRequest(req("correct-horse-battery-staple"))).toEqual({ ok: true });
    expect(authorizeApiRequest(req("  correct-horse-battery-staple "))).toEqual({ ok: true });
  });

  it("with APP_PASSKEY set: also enforced in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_PASSKEY", "correct-horse-battery-staple");
    expect(authorizeApiRequest(req("correct-horse-battery-staple"))).toEqual({ ok: true });
    expect(authorizeApiRequest(req()).ok).toBe(false);
  });

  it("without APP_PASSKEY: open outside production, closed in production", () => {
    vi.stubEnv("APP_PASSKEY", "");
    expect(authorizeApiRequest(req())).toEqual({ ok: true });
    vi.stubEnv("NODE_ENV", "production");
    expect(authorizeApiRequest(req())).toMatchObject({ ok: false, status: 401 });
  });
});

describe("passkeyMatches", () => {
  it("compares exactly, for any lengths", () => {
    expect(passkeyMatches("abc", "abc")).toBe(true);
    expect(passkeyMatches("abc", "abcd")).toBe(false);
    expect(passkeyMatches("", "abc")).toBe(false);
  });
});
