import { cookies } from "next/headers";
import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { careError, hash, id, snapshot, type CareIntent, type CareRequest, type Language } from "./care";

const SESSION_COOKIE = "carebridge_demo";
type Role = "senior" | "volunteer";
export type Actor = { workspaceId: string; profileId: string; userId: string; sessionId: string; role: Role; language: Language };

function db() {
  if (!env.DB) throw new Error("CareBridge persistence is not configured.");
  return env.DB;
}
const one = async <T>(statement: D1PreparedStatement) => (await statement.first<T>());
const now = () => new Date().toISOString();

export async function startDemo(role: Role) {
  const user = await getChatGPTUser();
  if (!user) return { error: careError("UNAUTHENTICATED", "Please sign in to start the fictional demo.", false, 401) };
  const database = db();
  let workspace = await one<{ id: string }>(database.prepare("SELECT id FROM workspaces WHERE owner_id = ?").bind(user.userId));
  const workspaceExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  if (!workspace) {
    const workspaceId = id();
    await database.batch([
      database.prepare("INSERT INTO workspaces (id, owner_id, expires_at) VALUES (?, ?, ?) ON CONFLICT(owner_id) DO NOTHING").bind(workspaceId, user.userId, workspaceExpiry),
      database.prepare("INSERT INTO profiles (id, workspace_id, alias, role, language) SELECT ?, id, 'Auntie Lim', 'senior', 'zh' FROM workspaces WHERE id = ?").bind(id(), workspaceId),
      database.prepare("INSERT INTO profiles (id, workspace_id, alias, role, language) SELECT ?, id, 'Priya', 'volunteer', 'en' FROM workspaces WHERE id = ?").bind(id(), workspaceId),
    ]);
    workspace = await one<{ id: string }>(database.prepare("SELECT id FROM workspaces WHERE owner_id = ?").bind(user.userId));
  }
  if (!workspace) throw new Error("Demo workspace setup failed.");
  const profile = await one<{ id: string }>(database.prepare("SELECT id FROM profiles WHERE workspace_id = ? AND role = ?").bind(workspace.id, role));
  if (!profile) throw new Error("Demo profile setup failed.");
  const sessionId = id();
  const expiry = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  await database.batch([
    database.prepare("UPDATE workspaces SET expires_at = ? WHERE id = ? AND owner_id = ?").bind(workspaceExpiry, workspace.id, user.userId),
    database.prepare("INSERT INTO demo_sessions (id, workspace_id, user_id, role, profile_id, expires_at) VALUES (?, ?, ?, ?, ?, ?)").bind(sessionId, workspace.id, user.userId, role, profile.id, expiry),
  ]);
  return { sessionId, workspaceId: workspace.id, profileId: profile.id };
}

export async function actor(requiredRole?: Role): Promise<Actor | Response> {
  const user = await getChatGPTUser();
  if (!user) return careError("UNAUTHENTICATED", "Please sign in to use the fictional demo.", false, 401);
  const sessionId = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sessionId) return careError("UNAUTHENTICATED", "Choose a demo role to continue.", false, 401);
  const session = await one<{ workspace_id: string; profile_id: string; role: Role; language: Language }>(db().prepare("SELECT s.workspace_id, s.profile_id, p.role, p.language FROM demo_sessions s JOIN workspaces w ON w.id = s.workspace_id AND w.owner_id = s.user_id JOIN profiles p ON p.id = s.profile_id AND p.workspace_id = w.id AND p.role = s.role WHERE s.id = ? AND s.user_id = ? AND s.expires_at > ? AND w.expires_at > ?").bind(sessionId, user.userId, now(), now()));
  if (!session) return careError("UNAUTHENTICATED", "Your demo session has expired. Please select a role again.", false, 401);
  if (requiredRole && session.role !== requiredRole) return careError("FORBIDDEN", "This action is available to the other demo role.", false, 403);
  return { workspaceId: session.workspace_id, profileId: session.profile_id, userId: user.userId, sessionId, role: session.role, language: session.language };
}

export const isResponse = (value: unknown): value is Response => value instanceof Response;
type Action = "confirm" | "propose" | "accept" | "decline-offer" | "cancel";
const reviewedDetails = (action: Action, details: { offerId?: string; proposedAt?: string; note?: string }) =>
  action === "propose" ? { proposedAt: details.proposedAt ?? null, note: details.note ?? null } : action === "accept" || action === "decline-offer" ? { offerId: details.offerId ?? null } : {};
const approvalSnapshotHash = (actorValue: Actor, request: CareRequest, action: Action, details: { offerId?: string; proposedAt?: string; note?: string }) =>
  hash(snapshot({ request, action, details: reviewedDetails(action, details), sessionId: actorValue.sessionId }));

export async function createDraft(actorValue: Actor, intent: CareIntent) {
  if (intent.clarificationQuestion) return careError("CLARIFICATION_REQUIRED", intent.clarificationQuestion, false, 422);
  const requestId = id();
  await db().prepare("INSERT INTO care_requests (id, workspace_id, senior_id, source_language, category, summary_en, readback, preferred_date, preferred_window, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(requestId, actorValue.workspaceId, actorValue.profileId, intent.sourceLanguage, intent.category, intent.summaryEn, intent.readback, intent.preferredDate, intent.preferredWindow, now()).run();
  return readRequest(actorValue, requestId);
}

export async function readRequest(actorValue: Actor, requestId: string): Promise<CareRequest | Response> {
  const request = await one<Record<string, string | number | null>>(db().prepare("SELECT r.*, senior.alias senior_alias, volunteer.alias volunteer_alias FROM care_requests r JOIN profiles senior ON senior.id = r.senior_id LEFT JOIN profiles volunteer ON volunteer.id = r.assigned_volunteer_id WHERE r.id = ? AND r.workspace_id = ?").bind(requestId, actorValue.workspaceId));
  if (!request) return careError("NOT_FOUND", "This care request is unavailable.", false, 404);
  if (actorValue.role === "senior" && request.senior_id !== actorValue.profileId) return careError("NOT_FOUND", "This care request is unavailable.", false, 404);
  if (actorValue.role === "volunteer" && !["open", "proposed", "scheduled"].includes(String(request.status))) return careError("NOT_FOUND", "This care request is unavailable.", false, 404);
  const offer = request.active_offer_id ? await one<Record<string, string | null>>(db().prepare("SELECT o.*, p.alias volunteer_alias FROM care_offers o JOIN profiles p ON p.id = o.volunteer_id WHERE o.id = ? AND o.workspace_id = ?").bind(request.active_offer_id, actorValue.workspaceId)) : null;
  return {
    id: String(request.id), version: Number(request.version), seniorAlias: String(request.senior_alias), sourceLanguage: request.source_language === "en" ? "en" : "zh",
    category: String(request.category), summaryEn: String(request.summary_en), preferredDate: request.preferred_date ? String(request.preferred_date) : null,
    preferredWindow: String(request.preferred_window), status: String(request.status) as CareRequest["status"],
    activeOffer: offer ? { id: String(offer.id), proposedAt: String(offer.proposed_at), note: offer.note, localizedText: String(offer.localized_text), status: String(offer.status), volunteerAlias: String(offer.volunteer_alias) } : null,
    assignedVolunteerAlias: request.volunteer_alias ? String(request.volunteer_alias) : null, scheduledAt: request.scheduled_at ? String(request.scheduled_at) : null, updatedAt: String(request.updated_at),
    ...(actorValue.role === "senior" ? { readback: String(request.readback) } : {}),
  };
}

export async function listRequests(actorValue: Actor) {
  const value = actorValue.role === "senior" ? actorValue.profileId : actorValue.workspaceId;
  const base = actorValue.role === "senior" ? "r.workspace_id = ? AND r.senior_id = ?" : "r.workspace_id = ? AND r.status IN ('open','proposed','scheduled')";
  const rows = await db().prepare(`SELECT r.id FROM care_requests r WHERE ${base} ORDER BY r.updated_at DESC LIMIT 50`).bind(actorValue.workspaceId, ...(actorValue.role === "senior" ? [value] : [])).all<{ id: string }>();
  const requests = await Promise.all(rows.results.map(({ id: requestId }) => readRequest(actorValue, requestId)));
  return requests.filter((request) => !isResponse(request));
}

export async function issueApproval(actorValue: Actor, requestId: string, action: Action, expectedVersion: number, details: { offerId?: string; proposedAt?: string; note?: string }) {
  const request = await readRequest(actorValue, requestId);
  if (isResponse(request)) return request;
  const required = action === "confirm" ? "draft" : action === "propose" ? "open" : action === "accept" || action === "decline-offer" ? "proposed" : ["draft", "open", "proposed", "scheduled"];
  const matchesStatus = Array.isArray(required) ? required.includes(request.status) : request.status === required;
  const needsOffer = action === "accept" || action === "decline-offer";
  if (request.version !== expectedVersion || !matchesStatus || (needsOffer && request.activeOffer?.id !== details.offerId)) {
    return careError("CONFLICT", "This request has changed. Refresh and review it again.", false, 409);
  }
  const token = id();
  const snapshotHash = await approvalSnapshotHash(actorValue, request, action, details);
  await db().prepare("INSERT INTO action_approvals (id, workspace_id, actor_id, action, resource_id, revision, snapshot_hash, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id(), actorValue.workspaceId, actorValue.profileId, action, requestId, request.version, snapshotHash, await hash(token), new Date(Date.now() + 10 * 60 * 1000).toISOString()).run();
  return { request, approvalToken: token };
}

export async function transition(actorValue: Actor, requestId: string, action: Action, expectedVersion: number, approvalToken: string, idempotencyKey: string, details: { offerId?: string; proposedAt?: string; note?: string } = {}) {
  const database = db();
  const payloadHash = await hash(snapshot({ requestId, action, expectedVersion, details: reviewedDetails(action, details) }));
  const previous = await one<{ payload_hash: string; result_json: string }>(database.prepare("SELECT payload_hash, result_json FROM idempotency_keys WHERE workspace_id = ? AND actor_id = ? AND operation = ? AND key = ?").bind(actorValue.workspaceId, actorValue.profileId, action, idempotencyKey));
  if (previous) return previous.payload_hash === payloadHash ? JSON.parse(previous.result_json) : careError("CONFLICT", "This retry has different details.", false, 409);
  const reviewed = await readRequest(actorValue, requestId);
  if (isResponse(reviewed)) return reviewed;
  const tokenHash = await hash(approvalToken);
  const approval = await one<{ id: string; snapshot_hash: string }>(database.prepare("SELECT id, snapshot_hash FROM action_approvals WHERE workspace_id = ? AND actor_id = ? AND action = ? AND resource_id = ? AND revision = ? AND token_hash = ? AND consumed_at IS NULL AND expires_at > ?").bind(actorValue.workspaceId, actorValue.profileId, action, requestId, expectedVersion, tokenHash, now()));
  if (!approval || reviewed.version !== expectedVersion || approval.snapshot_hash !== await approvalSnapshotHash(actorValue, reviewed, action, details)) return careError("CONFLICT", "That review has expired or changed. Please review again.", false, 409);
  const from = reviewed.status;
  const to = action === "confirm" || action === "decline-offer" ? "open" : action === "propose" ? "proposed" : action === "accept" ? "scheduled" : "canceled";
  const exactOffer = details.offerId === reviewed.activeOffer?.id;
  const allowed = (action === "confirm" && actorValue.role === "senior" && from === "draft") || (action === "propose" && actorValue.role === "volunteer" && from === "open") || (action === "accept" && actorValue.role === "senior" && from === "proposed" && exactOffer) || (action === "decline-offer" && actorValue.role === "senior" && from === "proposed" && exactOffer) || (action === "cancel" && actorValue.role === "senior" && from !== "canceled");
  if (!allowed) return careError("CONFLICT", "This action is no longer available.", false, 409);
  const newVersion = expectedVersion + 1;
  const updatedAt = now();
  let offerId: string | null = null;
  let localizedText: string | null = null;
  let proposedAt: string | null = null;
  if (action === "propose") {
    if (!details.proposedAt || !Number.isFinite(Date.parse(details.proposedAt)) || Date.parse(details.proposedAt) <= Date.now()) return careError("INVALID_INPUT", "Enter a future proposed date and time.", false, 400);
    offerId = id();
    proposedAt = new Date(details.proposedAt).toISOString();
    const locale = reviewed.sourceLanguage === "zh" ? "zh-SG" : "en-SG";
    const time = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Singapore", dateStyle: "long", timeStyle: "short" }).format(new Date(details.proposedAt));
    localizedText = reviewed.sourceLanguage === "zh"
      ? `Priya 提议在新加坡时间 ${time} 为您提供帮助。请确认或拒绝这个提议。`
      : `Priya proposes to help at ${time} Singapore time. Please accept or decline this offer.`;
  }
  const eventId = id();
  const marker = "EXISTS (SELECT 1 FROM request_events WHERE id = ? AND workspace_id = ? AND request_id = ?)";
  const markerValues = [eventId, actorValue.workspaceId, requestId];
  const statements: D1PreparedStatement[] = [
    database.prepare("INSERT INTO request_events (id, workspace_id, request_id, actor_id, from_status, to_status, version, event_type) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM care_requests WHERE id = ? AND workspace_id = ? AND version = ? AND status = ?) AND EXISTS (SELECT 1 FROM action_approvals WHERE id = ? AND workspace_id = ? AND actor_id = ? AND consumed_at IS NULL AND expires_at > ?) AND NOT EXISTS (SELECT 1 FROM idempotency_keys WHERE workspace_id = ? AND actor_id = ? AND operation = ? AND key = ?)")
      .bind(eventId, actorValue.workspaceId, requestId, actorValue.profileId, from, to, newVersion, action, requestId, actorValue.workspaceId, expectedVersion, from, approval.id, actorValue.workspaceId, actorValue.profileId, now(), actorValue.workspaceId, actorValue.profileId, action, idempotencyKey),
    database.prepare(action === "propose"
      ? "UPDATE care_requests SET status = ?, version = ?, active_offer_id = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND version = ? AND status = ? AND EXISTS (SELECT 1 FROM request_events WHERE id = ?)"
      : action === "accept"
        ? "UPDATE care_requests SET status = ?, version = ?, scheduled_at = ?, assigned_volunteer_id = (SELECT volunteer_id FROM care_offers WHERE id = ?), updated_at = ? WHERE id = ? AND workspace_id = ? AND version = ? AND status = ? AND EXISTS (SELECT 1 FROM request_events WHERE id = ?)"
        : action === "decline-offer" || action === "cancel"
          ? "UPDATE care_requests SET status = ?, version = ?, active_offer_id = NULL, assigned_volunteer_id = NULL, scheduled_at = NULL, updated_at = ? WHERE id = ? AND workspace_id = ? AND version = ? AND status = ? AND EXISTS (SELECT 1 FROM request_events WHERE id = ?)"
          : "UPDATE care_requests SET status = ?, version = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND version = ? AND status = ? AND EXISTS (SELECT 1 FROM request_events WHERE id = ?)")
      .bind(to, newVersion, ...(action === "propose" ? [offerId] : action === "accept" ? [reviewed.activeOffer?.proposedAt, details.offerId] : []), updatedAt, requestId, actorValue.workspaceId, expectedVersion, from, eventId),
  ];
  if (offerId) {
    statements.push(database.prepare(`INSERT INTO care_offers (id, workspace_id, request_id, volunteer_id, proposed_at, note, localized_text, status) SELECT ?, ?, ?, ?, ?, ?, ?, 'proposed' WHERE ${marker}`).bind(offerId, actorValue.workspaceId, requestId, actorValue.profileId, proposedAt, details.note ?? null, localizedText, ...markerValues));
  }
  if (action === "decline-offer") {
    statements.push(database.prepare(`UPDATE care_offers SET status = 'declined' WHERE id = ? AND workspace_id = ? AND request_id = ? AND status = 'proposed' AND ${marker}`).bind(details.offerId, actorValue.workspaceId, requestId, ...markerValues));
  }
  if (action === "accept") {
    statements.push(database.prepare(`UPDATE care_offers SET status = 'accepted' WHERE id = ? AND workspace_id = ? AND request_id = ? AND status = 'proposed' AND ${marker}`).bind(details.offerId, actorValue.workspaceId, requestId, ...markerValues));
  }
  if (action === "cancel" && reviewed.activeOffer) {
    statements.push(database.prepare(`UPDATE care_offers SET status = 'withdrawn' WHERE id = ? AND workspace_id = ? AND request_id = ? AND ${marker}`).bind(reviewed.activeOffer.id, actorValue.workspaceId, requestId, ...markerValues));
  }
  const proposedOffer = offerId ? {
    id: offerId,
    proposedAt: proposedAt ?? "",
    note: details.note ?? null,
    localizedText: localizedText ?? "",
    status: "proposed",
    volunteerAlias: "Priya",
  } : null;
  const committed: CareRequest = {
    ...reviewed,
    version: newVersion,
    status: to,
    activeOffer: action === "propose" ? proposedOffer : action === "decline-offer" || action === "cancel" ? null : action === "accept" && reviewed.activeOffer ? { ...reviewed.activeOffer, status: "accepted" } : reviewed.activeOffer,
    assignedVolunteerAlias: action === "accept" ? reviewed.activeOffer?.volunteerAlias ?? null : null,
    scheduledAt: action === "accept" ? reviewed.activeOffer?.proposedAt ?? null : null,
    updatedAt,
  };
  statements.push(
    database.prepare(`UPDATE action_approvals SET consumed_at = ? WHERE id = ? AND ${marker}`).bind(now(), approval.id, ...markerValues),
    database.prepare(`INSERT INTO consent_records (id, workspace_id, actor_id, action, resource_id, revision, snapshot_hash, sharing_scope, granted_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${marker}`).bind(id(), actorValue.workspaceId, actorValue.profileId, action, requestId, expectedVersion, approval.snapshot_hash, "fictional-demo", updatedAt, ...markerValues),
    database.prepare(`INSERT INTO idempotency_keys (id, workspace_id, actor_id, operation, key, payload_hash, result_json) SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${marker}`).bind(id(), actorValue.workspaceId, actorValue.profileId, action, idempotencyKey, payloadHash, JSON.stringify(committed), ...markerValues),
  );
  const result = await database.batch(statements);
  if (result[0].meta.changes !== 1) {
    const raced = await one<{ payload_hash: string; result_json: string }>(database.prepare("SELECT payload_hash, result_json FROM idempotency_keys WHERE workspace_id = ? AND actor_id = ? AND operation = ? AND key = ?").bind(actorValue.workspaceId, actorValue.profileId, action, idempotencyKey));
    if (raced && raced.payload_hash === payloadHash) return JSON.parse(raced.result_json);
    return careError("CONFLICT", "This request was updated elsewhere. Refresh and try again.", false, 409);
  }
  return committed;
}

export const sessionCookie = (response: Response, token: string) => {
  response.headers.append("Set-Cookie", `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=28800`);
  return response;
};
