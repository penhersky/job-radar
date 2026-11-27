import type { z } from "zod";
import { SourceError } from "./errors";

/** Parse external data at the boundary; a shape mismatch is a `schema` source error. */
export function parseOrThrow<T>(schema: z.ZodType<T>, data: unknown, what: string): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const issues = result.error.issues
    .slice(0, 3)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("; ");
  throw new SourceError("schema", `unexpected ${what} shape: ${issues}`);
}
