import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { auditColumns, tstz } from "./columns";
import { companies, resources } from "./companies";
import { adapterType, configOrigin, ownerType, sourceStatus } from "./enums";

export const sources = pgTable(
  "sources",
  {
    /** Readable slug: slug(owner name), plus -2, -3 for extra sources. Immutable. */
    id: text("id").primaryKey(),
    ownerType: ownerType("owner_type").notNull(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    resourceId: uuid("resource_id").references(() => resources.id, { onDelete: "cascade" }),
    url: text("url"),
    adapter: adapterType("adapter"),
    adapterConfig: jsonb("adapter_config"),
    configOrigin: configOrigin("config_origin"),
    enabled: boolean("enabled").notNull().default(true),
    status: sourceStatus("status").notNull().default("unconfigured"),
    lastRunAt: tstz("last_run_at"),
    lastOkAt: tstz("last_ok_at"),
    /** Raw count before filtering. */
    lastJobCount: integer("last_job_count"),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    lastError: text("last_error"),
    notes: text("notes"),
    ...auditColumns,
  },
  (t) => [
    check(
      "sources_owner_ck",
      sql`(${t.ownerType} = 'company' and ${t.companyId} is not null and ${t.resourceId} is null)
       or (${t.ownerType} = 'resource' and ${t.resourceId} is not null and ${t.companyId} is null)`,
    ),
    index("sources_company_idx").on(t.companyId),
    index("sources_resource_idx").on(t.resourceId),
    index("sources_status_idx").on(t.status),
  ],
).enableRLS();
