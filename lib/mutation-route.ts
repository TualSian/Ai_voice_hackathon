import { careError, careOk, isRecord } from "@/lib/care";
import { actor, isResponse, transition } from "@/lib/care-server";

export function isSingaporeTime(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+08:00$/.test(value)) return false;
  const utc = Date.parse(value);
  return Number.isFinite(utc) && new Date(utc + 28800000).toISOString().slice(0, 19) === value.slice(0, 19);
}

export async function mutate(request: Request, context: { params: Promise<{ id: string }> }, action: "confirm" | "propose" | "accept" | "decline-offer" | "cancel", role: "senior" | "volunteer") {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return careError("FORBIDDEN", "This action must come from CareBridge.", false, 403);
  const current = await actor(role);
  if (isResponse(current)) return current;
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1 || typeof body.approvalToken !== "string" || body.approvalToken.length < 16 || typeof body.idempotencyKey !== "string" || body.idempotencyKey.length < 16) {
    return careError("INVALID_INPUT", "Review this action before submitting it.");
  }
  const details = {
    ...(typeof body.offerId === "string" ? { offerId: body.offerId } : {}),
    ...(typeof body.proposedAt === "string" ? { proposedAt: body.proposedAt } : {}),
    ...(typeof body.note === "string" ? { note: body.note.slice(0, 280) } : {}),
  };
  if ((action === "accept" || action === "decline-offer") && !details.offerId) return careError("INVALID_INPUT", "Choose the offer you reviewed.");
  if (action === "propose" && (!details.proposedAt || !isSingaporeTime(details.proposedAt))) return careError("INVALID_INPUT", "Enter a valid Singapore time.");
  const result = await transition(current, (await context.params).id, action, body.expectedVersion, body.approvalToken, body.idempotencyKey, details);
  return isResponse(result) ? result : careOk(result);
}
