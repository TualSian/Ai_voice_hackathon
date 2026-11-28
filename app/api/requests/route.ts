import { careOk } from "@/lib/care";
import { actor, isResponse, listRequests } from "@/lib/care-server";

export async function GET() {
  const current = await actor();
  if (isResponse(current)) return current;
  const requests = await listRequests(current);
  return careOk(requests);
}
