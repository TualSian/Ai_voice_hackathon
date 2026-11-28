import { z } from "zod";
import { careError, careOk } from "@/lib/care";
import { actor, isResponse } from "@/lib/care-server";
import { exchangeLive, ProviderFailure } from "@/lib/providers";
import { providerLimit } from "@/lib/provider-limit";

export async function POST(request: Request) {
  const current = await actor("senior");
  if (isResponse(current)) return current;
  const body = z.object({ sdp: z.string().startsWith("v=0").max(36000), language: z.enum(["en", "zh"]) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return careError("INVALID_INPUT", "A valid microphone connection is required.");
  try {
    const limited = await providerLimit(current.workspaceId, "live");
    if (limited) return limited;
    return careOk(await exchangeLive(body.data.sdp, body.data.language));
  } catch (error) {
    if (error instanceof ProviderFailure) return careError(error.status === 502 ? "PROVIDER_ERROR" : "UNAVAILABLE", error.message, true, error.status);
    return careError("UNAVAILABLE", "Live voice is currently unavailable. Please use text.", true, 503);
  }
}
