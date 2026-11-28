import { careError, careOk, isRecord, type CareIntent } from "@/lib/care";
import { actor, createDraft, isResponse } from "@/lib/care-server";

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function POST(request: Request) {
  const current = await actor("senior");
  if (isResponse(current)) return current;
  const value: unknown = await request.json().catch(() => null);
  if (!isRecord(value)
    || (value.sourceLanguage !== "en" && value.sourceLanguage !== "zh")
    || !["grocery_assistance", "companionship", "digital_assistance", "transport_assistance", "other"].includes(String(value.category))
    || typeof value.summaryEn !== "string" || value.summaryEn.trim().length < 3 || value.summaryEn.length > 240
    || typeof value.readback !== "string" || value.readback.trim().length < 3 || value.readback.length > 600
    || !["morning", "afternoon", "evening", "unspecified"].includes(String(value.preferredWindow))
    || (value.preferredDate !== null && !isCalendarDate(value.preferredDate))
    || (value.clarificationQuestion !== null && (typeof value.clarificationQuestion !== "string" || value.clarificationQuestion.length > 300))) {
    return careError("INVALID_INPUT", "Please review the request details before continuing.");
  }
  const result = await createDraft(current, {
    sourceLanguage: value.sourceLanguage, category: value.category as CareIntent["category"], summaryEn: value.summaryEn.trim(),
    readback: value.readback.trim(), preferredDate: value.preferredDate, preferredWindow: value.preferredWindow as CareIntent["preferredWindow"],
    clarificationQuestion: value.clarificationQuestion,
  });
  return isResponse(result) ? result : careOk(result);
}
