import { careOk } from "@/lib/care";
import { actor, isResponse, readRequest } from "@/lib/care-server";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const current = await actor();
  if (isResponse(current)) return current;
  const result = await readRequest(current, (await params).id);
  return isResponse(result) ? result : careOk(result);
}
