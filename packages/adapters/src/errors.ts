export type SourceErrorKind = "http" | "parse" | "schema" | "timeout" | "blocked";

/** Thrown by adapters and the HTTP client. A source failure, never a crash. */
export class SourceError extends Error {
  readonly kind: SourceErrorKind;
  readonly status: number | undefined;
  readonly url: string | undefined;

  constructor(
    kind: SourceErrorKind,
    message: string,
    details: { status?: number; url?: string; cause?: unknown } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.name = "SourceError";
    this.kind = kind;
    this.status = details.status;
    this.url = details.url;
  }
}

export function isSourceError(e: unknown): e is SourceError {
  return e instanceof SourceError;
}
