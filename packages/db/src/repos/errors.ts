/** A write that conflicts with existing data (duplicate name, already linked, wrong state). → HTTP 409. */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}
