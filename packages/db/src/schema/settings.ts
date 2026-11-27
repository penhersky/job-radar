import { jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { tstz } from "./columns";

/** Keys: `profile` (ProfileSchema), `candidate` ({ markdown }). */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: tstz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}).enableRLS();
