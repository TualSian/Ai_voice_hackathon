import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const createdAt = text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`);

export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull().unique(),
  expiresAt: text("expires_at").notNull(), createdAt,
});
export const demoSessions = sqliteTable("demo_sessions", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  userId: text("user_id").notNull(), role: text("role", { enum: ["senior", "volunteer"] }).notNull(),
  profileId: text("profile_id").notNull(), expiresAt: text("expires_at").notNull(), createdAt,
}, (table) => [index("demo_sessions_workspace_idx").on(table.workspaceId)]);
export const profiles = sqliteTable("profiles", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  alias: text("alias").notNull(), role: text("role", { enum: ["senior", "volunteer"] }).notNull(),
  language: text("language").notNull(), createdAt,
}, (table) => [uniqueIndex("profiles_workspace_role_idx").on(table.workspaceId, table.role)]);
export const careRequests = sqliteTable("care_requests", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  seniorId: text("senior_id").notNull().references(() => profiles.id), sourceLanguage: text("source_language").notNull(),
  category: text("category").notNull(), summaryEn: text("summary_en").notNull(), readback: text("readback").notNull(),
  preferredDate: text("preferred_date"), preferredWindow: text("preferred_window").notNull().default("unspecified"),
  status: text("status").notNull().default("draft"), version: integer("version").notNull().default(1),
  activeOfferId: text("active_offer_id"), assignedVolunteerId: text("assigned_volunteer_id").references(() => profiles.id),
  scheduledAt: text("scheduled_at"), createdAt, updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [index("care_requests_workspace_status_idx").on(table.workspaceId, table.status)]);
export const careOffers = sqliteTable("care_offers", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  requestId: text("request_id").notNull().references(() => careRequests.id), volunteerId: text("volunteer_id").notNull().references(() => profiles.id),
  proposedAt: text("proposed_at").notNull(), note: text("note"), localizedText: text("localized_text").notNull(),
  status: text("status").notNull().default("draft"), createdAt,
});
export const actionApprovals = sqliteTable("action_approvals", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  actorId: text("actor_id").notNull().references(() => profiles.id), action: text("action").notNull(), resourceId: text("resource_id").notNull(),
  revision: integer("revision").notNull(), snapshotHash: text("snapshot_hash").notNull(), tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(), consumedAt: text("consumed_at"), createdAt,
});
export const consentRecords = sqliteTable("consent_records", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  actorId: text("actor_id").notNull().references(() => profiles.id), action: text("action").notNull(), resourceId: text("resource_id").notNull(),
  revision: integer("revision").notNull(), snapshotHash: text("snapshot_hash").notNull(), sharingScope: text("sharing_scope").notNull(),
  grantedAt: text("granted_at").notNull(),
});
export const requestEvents = sqliteTable("request_events", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  requestId: text("request_id").notNull().references(() => careRequests.id), actorId: text("actor_id").notNull().references(() => profiles.id),
  fromStatus: text("from_status"), toStatus: text("to_status").notNull(), version: integer("version").notNull(), eventType: text("event_type").notNull(), createdAt,
});
export const idempotencyKeys = sqliteTable("idempotency_keys", {
  id: text("id").primaryKey(), workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  actorId: text("actor_id").notNull().references(() => profiles.id), operation: text("operation").notNull(), key: text("key").notNull(),
  payloadHash: text("payload_hash").notNull(), resultJson: text("result_json").notNull(), createdAt,
}, (table) => [uniqueIndex("idempotency_scope_idx").on(table.workspaceId, table.actorId, table.operation, table.key)]);

export const providerLimits = sqliteTable("provider_limits", {
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  operation: text("operation").notNull(),
  minute: integer("minute").notNull(),
  used: integer("used").notNull(),
}, (table) => [uniqueIndex("provider_limit_scope_idx").on(table.workspaceId, table.operation)]);
