import { careError, careOk, isRecord } from "@/lib/care";
import { actor, isResponse, issueApproval } from "@/lib/care-server";
import { isSingaporeTime } from "@/lib/mutation-route";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || !["confirm", "propose", "accept", "decline-offer", "cancel"].includes(String(body.action))) return careError("INVALID_INPUT", "Choose an action to review.");
  const action = body.action as "confirm" | "propose" | "accept" | "decline-offer" | "cancel";
  const details = isRecord(body.details) ? {
    ...(typeof body.details.offerId === "string" ? { offerId: body.details.offerId } : {}),
    ...(typeof body.details.proposedAt === "string" ? { proposedAt: body.details.proposedAt } : {}),
    ...(typeof body.details.note === "string" ? { note: body.details.note.slice(0, 280) } : {}),
  } : {};
  if ((action === "accept" || action === "decline-offer") && !details.offerId) return careError("INVALID_INPUT", "Choose the offer you reviewed.");
  if (action === "propose" && (!details.proposedAt || !isSingaporeTime(details.proposedAt) || Date.parse(details.proposedAt) <= Date.now())) return careError("INVALID_INPUT", "Enter a future time in Singapore.");
  const current = await actor(action === "propose" ? "volunteer" : "senior");
  if (isResponse(current)) return current;
  if (typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) return careError("INVALID_INPUT", "Choose the exact request revision to review.");
  const result = await issueApproval(current, (await params).id, action, body.expectedVersion, details);
  return isResponse(result) ? result : careOk(result);
}
