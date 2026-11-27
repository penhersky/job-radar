import type { Db } from "./client";

/** Anything that can run queries: the db itself or a transaction. */
export type DbOrTx = Pick<Db, "select" | "insert" | "update" | "delete" | "execute">;
