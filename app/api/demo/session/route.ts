import { careError, careOk, isRecord } from "@/lib/care";
import { sessionCookie, startDemo } from "@/lib/care-server";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return careError("FORBIDDEN", "This action must come from CareBridge.", false, 403);
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || (body.role !== "senior" && body.role !== "volunteer") || (body.language !== "en" && body.language !== "zh")) {
    return careError("INVALID_INPUT", "Choose a demo role and language.");
  }
  try {
    const result = await startDemo(body.role);
    if ("error" in result) return result.error;
    return sessionCookie(careOk({ role: body.role, workspaceId: result.workspaceId }), result.sessionId);
  } catch {
    return careError("UNAVAILABLE", "The secure demo workspace is not ready yet.", true, 503);
  }
}
