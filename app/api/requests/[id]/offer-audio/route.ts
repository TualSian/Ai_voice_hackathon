import { z } from "zod";
import { careError } from "@/lib/care";
import { actor, isResponse, readRequest } from "@/lib/care-server";
import { offerSpeech, ProviderFailure } from "@/lib/providers";
import { providerLimit } from "@/lib/provider-limit";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await actor("senior");
  if (isResponse(current)) return current;
  const body = z.object({ offerId: z.string().uuid(), expectedVersion: z.number().int().positive(), language: z.enum(["en", "zh"]) }).strict().safeParse(await request.json().catch(() => null));
  if (!body.success) return careError("INVALID_INPUT", "Choose a current offer and language.");
  const careRequest = await readRequest(current, (await params).id);
  if (isResponse(careRequest)) return careRequest;
  const offer = careRequest.activeOffer;
  if (!offer || careRequest.status !== "proposed" || body.data.offerId !== offer.id || body.data.expectedVersion !== careRequest.version) return careError("CONFLICT", "This offer changed. Review the current proposal.", false, 409);
  if (body.data.language !== careRequest.sourceLanguage) return careError("INVALID_INPUT", "Choose the language shown in the offer.");
  try {
    const limited = await providerLimit(current.workspaceId, "offer");
    if (limited) return limited;
    return await offerSpeech(offer.localizedText, careRequest.sourceLanguage);
  } catch (error) {
    if (error instanceof ProviderFailure) return careError(error.status === 502 ? "PROVIDER_ERROR" : "UNAVAILABLE", error.message, true, error.status);
    return careError("UNAVAILABLE", "The voice message is unavailable. Please read the offer text.", true, 503);
  }
}
