import { z } from "zod";
import { careError, careOk, sgDate } from "@/lib/care";
import { actor, isResponse } from "@/lib/care-server";
import { interpretCare, ProviderFailure } from "@/lib/providers";
import { providerLimit } from "@/lib/provider-limit";

export async function POST(request: Request) {
  const current = await actor("senior");
  if (isResponse(current)) return current;
  const body = z.object({ utterance: z.string().trim().min(1).max(1800), languageHint: z.enum(["en", "zh"]) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return careError("INVALID_INPUT", "Enter a short fictional request for support.");
  try {
    const limited = await providerLimit(current.workspaceId, "interpret");
    if (limited) return limited;
    return careOk(await interpretCare(body.data.utterance, body.data.languageHint, sgDate()));
  } catch (error) {
    if (error instanceof ProviderFailure) return careError(error.status === 502 ? "PROVIDER_ERROR" : "UNAVAILABLE", error.message, true, error.status);
    return careError("UNAVAILABLE", "Care interpretation is unavailable. Please use the text request form.", true, 503);
  }
}
