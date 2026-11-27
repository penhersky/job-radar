import { sql, type SQL } from "drizzle-orm";

/** Rows per batched statement (keeps parameter counts well under Postgres' 65k limit). */
export const BATCH = 500;

export function chunk<T>(items: readonly T[], size = BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * `(VALUES ($1::text, $2::int), …) AS v(col1, col2)` for `UPDATE … FROM`.
 * `columns` maps column name → SQL type cast.
 */
export function valuesTable<T>(
  alias: string,
  columns: Record<string, string>,
  rows: readonly T[],
  pick: (row: T) => unknown[],
): SQL {
  const names = Object.keys(columns);
  const casts = Object.values(columns);
  const tuples = rows.map((row) => {
    const vals = pick(row);
    return sql`(${sql.join(
      vals.map((v, i) => sql`${v}::${sql.raw(casts[i]!)}`),
      sql`, `,
    )})`;
  });
  return sql`(values ${sql.join(tuples, sql`, `)}) as ${sql.raw(alias)}(${sql.raw(names.join(", "))})`;
}
