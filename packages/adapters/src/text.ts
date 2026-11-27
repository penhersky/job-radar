import { load } from "cheerio";

export const MAX_DESCRIPTION = 8000;

const BLOCK_BREAK = /<(?:br\s*\/?|\/(?:p|div|li|ul|ol|h[1-6]|tr|section|article|blockquote))\s*>/gi;
const LIST_ITEM = /<li[^>]*>/gi;

/** HTML → plain text: block elements become line breaks, whitespace collapsed, capped. */
export function htmlToText(html: string | null | undefined, max = MAX_DESCRIPTION): string {
  if (!html) return "";
  const withBreaks = html.replace(BLOCK_BREAK, "\n").replace(LIST_ITEM, "\n• ");
  const text = load(withBreaks).text();
  return collapse(text).slice(0, max);
}

/** Decode HTML entities once (Greenhouse sends entity-escaped HTML). */
export function decodeEntities(s: string): string {
  return load(`<textarea>${s}</textarea>`)("textarea").text();
}

/** Collapse runs of spaces and blank lines; trim. */
export function collapse(text: string): string {
  return text
    .replace(/\u00a0/g, " ") // non-breaking space
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function plain(text: string | null | undefined, max = MAX_DESCRIPTION): string | undefined {
  const t = collapse(text ?? "");
  return t ? t.slice(0, max) : undefined;
}
