import { sha1 } from "@noble/hashes/legacy.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

/** Synchronous SHA-1 hex digest. Works in Node and in the browser (no node:crypto). */
export function sha1Hex(input: string): string {
  return bytesToHex(sha1(utf8ToBytes(input)));
}
