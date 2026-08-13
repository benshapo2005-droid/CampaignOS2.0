import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const owners = sqliteTable("owners", {
  id: text("id").primaryKey(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const ownerAliases = sqliteTable(
  "owner_aliases",
  {
    ownerId: text("owner_id").notNull(),
    kind: text("kind").notNull(),
    aliasValue: text("alias_value").notNull(),
    source: text("source").notNull(),
    verifiedAt: text("verified_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.aliasValue] }),
    index("owner_aliases_owner_idx").on(table.ownerId),
  ],
);

export const campaigns = sqliteTable(
  "campaigns",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    title: text("title").notNull(),
    scenarioPackId: text("scenario_pack_id").notNull(),
    scenarioPackVersion: text("scenario_pack_version").notNull(),
    stateVersion: integer("state_version").notNull(),
    stateJson: text("state_json").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("campaigns_owner_updated_idx").on(table.ownerId, table.updatedAt)],
);

export const campaignSecrets = sqliteTable("campaign_secrets", {
  campaignId: text("campaign_id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  engineSchemaVersion: integer("engine_schema_version").notNull(),
  secretJson: text("secret_json").notNull(),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const storedFiles = sqliteTable(
  "stored_files",
  {
    id: text("id").primaryKey(),
    campaignId: text("campaign_id").notNull(),
    ownerId: text("owner_id").notNull(),
    objectKey: text("object_key").notNull().unique(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    checksumSha256: text("checksum_sha256").notNull().default(""),
    version: integer("version").notNull().default(1),
    status: text("status").notNull().default("available"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("stored_files_owner_campaign_idx").on(table.ownerId, table.campaignId)],
);
