/** Values seen in the sheet (docs/data-model.md → Sheet import); the UI also offers any value already stored. */
export const KNOWN_INTERESTS = ["Interst", "Can be", "Need replase"];
export const KNOWN_SIZES = ["Very-small (1-12)", "Small (12-40)", "Medium (40-100)", "Large (100-500)", "X-Large (500-2k)", "Corporation (2k+)"];

/** Known values first, then anything else in use, without duplicates or blanks. */
export function optionsFrom(known: readonly string[], used: readonly (string | null | undefined)[]): string[] {
  const out = [...known];
  for (const v of used) if (v && !out.includes(v)) out.push(v);
  return out;
}
