import { timestamp } from "drizzle-orm/pg-core";

/** timestamptz, as JS Date (UTC). */
export const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** created_at / updated_at for user-editable tables. */
export const auditColumns = {
  createdAt: tstz("created_at").notNull().defaultNow(),
  updatedAt: tstz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};
