// Interim auth (until Supabase Auth in M3): the app passkey, entered once and kept in localStorage.
const STORAGE_KEY = "job-radar:passkey";

/** Fired when the server rejects the stored passkey, so the gate can ask again. */
export const PASSKEY_REJECTED_EVENT = "job-radar:passkey-rejected";

export function getPasskey(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // private mode / blocked storage
  }
}

export function setPasskey(value: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // Storage unavailable: the gate keeps the key in memory for this tab only.
  }
  memoryKey = value;
}

export function clearPasskey(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  memoryKey = null;
}

/** Fallback when localStorage is blocked. */
let memoryKey: string | null = null;

export function currentPasskey(): string | null {
  return typeof window === "undefined" ? null : (getPasskey() ?? memoryKey);
}

export function notifyPasskeyRejected(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PASSKEY_REJECTED_EVENT));
}
