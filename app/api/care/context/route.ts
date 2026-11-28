import { careOk } from "@/lib/care";
import { actor, isResponse, listRequests } from "@/lib/care-server";
import { providerAvailability } from "@/lib/providers";

export async function GET() {
  const current = await actor();
  if (isResponse(current)) return current;
  return careOk({ role: current.role, language: current.language, requests: await listRequests(current), providers: providerAvailability(), fictional: true });
}
