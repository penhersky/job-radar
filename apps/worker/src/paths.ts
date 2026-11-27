import { isAbsolute, resolve } from "node:path";

/**
 * Resolve a path the user typed. `pnpm worker …` runs the CLI inside apps/worker,
 * so relative paths are taken from where the command was started (pnpm's INIT_CWD).
 */
export function userPath(p: string): string {
  return isAbsolute(p) ? p : resolve(process.env.INIT_CWD ?? process.cwd(), p);
}
