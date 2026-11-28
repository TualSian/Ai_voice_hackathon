export type Language = "en" | "zh";
export type RequestStatus = "draft" | "open" | "proposed" | "scheduled" | "canceled";
export type CareIntent = {
  sourceLanguage: Language;
  category: "grocery_assistance" | "companionship" | "digital_assistance" | "transport_assistance" | "other";
  summaryEn: string; preferredDate: string | null; preferredWindow: "morning" | "afternoon" | "evening" | "unspecified";
  clarificationQuestion: string | null; readback: string;
};
export type CareOffer = { id: string; proposedAt: string; note: string | null; localizedText: string; status: string; volunteerAlias: string };
export type CareRequest = {
  id: string; version: number; seniorAlias: string; sourceLanguage: Language; category: string; summaryEn: string;
  preferredDate: string | null; preferredWindow: string; status: RequestStatus; activeOffer: CareOffer | null;
  assignedVolunteerAlias: string | null; scheduledAt: string | null; updatedAt: string; readback?: string;
};
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; retryable: boolean } };
const headers = { "Cache-Control": "private, no-store" };
export const careError = (code: string, message: string, retryable = false, status = 400) =>
  Response.json({ ok: false, error: { code, message, retryable } } satisfies ApiResult<never>, { status, headers });
export const careOk = <T>(data: T) => Response.json({ ok: true, data } satisfies ApiResult<T>, { headers });
export const id = () => crypto.randomUUID();
export const hash = async (value: string) => {
  const data = new TextEncoder().encode(value);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data))).map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
const stable = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)).map(([key, child]) => [key, stable(child)]));
  return value;
};
export const snapshot = (value: unknown) => JSON.stringify(stable(value));
export const sgDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
