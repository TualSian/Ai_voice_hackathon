import { mutate } from "@/lib/mutation-route";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return mutate(request, context, "decline-offer", "senior");
}
