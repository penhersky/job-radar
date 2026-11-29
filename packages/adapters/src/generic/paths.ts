// Dot paths and {path} templates for generic configs (docs/adapters.md → json). Paths are looked
// up, never evaluated: no eval, no JSONPath, no expressions.

/**
 * `resolvePath(obj, "data.jobs.0.title")`: walk object keys; a numeric segment indexes an array.
 * `""` is the value itself. Only own properties are read (no `__proto__`/`constructor` tricks).
 */
export function resolvePath(value: unknown, path: string): unknown {
  if (path === "") return value;
  let cur: unknown = value;
  for (const seg of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      if (!/^\d+$/.test(seg)) return undefined;
      cur = cur[Number(seg)];
      continue;
    }
    if (typeof cur !== "object" || !Object.hasOwn(cur, seg)) return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

/** A `fields.url` value that starts with http(s) is a template; anything else is a dot path. */
export const isUrlTemplate = (s: string) => /^https?:\/\//i.test(s);

const PLACEHOLDER = /\{([^{}]*)\}/g;

/**
 * `renderTemplate("https://x.com/jobs/{slug}", item)`: placeholders are dot paths into `item`;
 * values are URL-encoded. A missing or non-scalar value → undefined (the job has no URL).
 */
export function renderTemplate(template: string, item: unknown): string | undefined {
  let missing = false;
  const out = template.replace(PLACEHOLDER, (_, path: string) => {
    const v = resolvePath(item, path.trim());
    if (typeof v === "string" || typeof v === "number" || typeof v === "bigint") return encodeURIComponent(String(v));
    missing = true;
    return "";
  });
  return missing ? undefined : out;
}

/** Scalar → trimmed string; an array of scalars → joined with "; "; anything else → undefined. */
export function asText(v: unknown): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    const parts = v.map(asText).filter((p): p is string => !!p && typeof p === "string");
    return parts.length ? parts.join("; ") : undefined;
  }
  return undefined;
}

/** ISO string from a date string or epoch (seconds or ms); undefined when it doesn't parse. */
export function asIsoDate(v: unknown): string | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  if (typeof v !== "string" || !v.trim()) return undefined;
  const s = v.trim();
  if (/^\d+$/.test(s)) return asIsoDate(Number(s));
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}
