import { sql } from "drizzle-orm";
import { boolean, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { auditColumns } from "./columns";

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    careerUrl: text("career_url"),
    linkedinUrl: text("linkedin_url"),
    size: text("size"),
    interest: text("interest"),
    recruiterContact: text("recruiter_contact"),
    techContact: text("tech_contact"),
    personalLetter: text("personal_letter"),
    notes: text("notes"),
    archived: boolean("archived").notNull().default(false),
    ...auditColumns,
  },
  (t) => [uniqueIndex("companies_name_lower_uq").on(sql`lower(${t.name})`)],
).enableRLS();

export const resources = pgTable(
  "resources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    url: text("url"),
    kind: text("kind"),
    notes: text("notes"),
    archived: boolean("archived").notNull().default(false),
    ...auditColumns,
  },
  (t) => [uniqueIndex("resources_name_lower_uq").on(sql`lower(${t.name})`)],
).enableRLS();
