import { careError } from "@/lib/care";
import { actor, isResponse, readRequest } from "@/lib/care-server";
import { inworldBrief, ProviderFailure } from "@/lib/providers";
import { providerLimit } from "@/lib/provider-limit";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await actor("volunteer");
  if (isResponse(current)) return current;
  const careRequest = await readRequest(current, (await params).id);
  if (isResponse(careRequest)) return careRequest;
  const date = careRequest.preferredDate
    ? new Intl.DateTimeFormat("en-SG", { dateStyle: "full", timeZone: "Asia/Singapore" }).format(new Date(`${careRequest.preferredDate}T00:00:00+08:00`))
    : "open";
  const window = careRequest.preferredWindow === "unspecified" ? "open" : careRequest.preferredWindow;
  const text = `CareBridge briefing. Fictional request from ${careRequest.seniorAlias}. ${careRequest.summaryEn.replace(/[.!?]+$/, "")}. The preferred day is ${date}. The preferred time window is ${window}.`;
  try {
    const limited = await providerLimit(current.workspaceId, "briefing");
    if (limited) return limited;
    return await inworldBrief(text);
  } catch (error) {
    if (error instanceof ProviderFailure) return careError(error.status === 502 ? "PROVIDER_ERROR" : "UNAVAILABLE", error.message, true, error.status);
    return careError("UNAVAILABLE", "Voice briefing is unavailable. Read the text briefing instead.", true, 503);
  }
}
