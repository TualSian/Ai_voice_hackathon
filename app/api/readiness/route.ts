import { env } from "cloudflare:workers";

export const dynamic = "force-dynamic";

export async function GET() {
  let ready = false;
  try {
    const database = env.DB;
    if (database) {
      const checks = await database.batch([
        database.prepare("SELECT id FROM care_requests LIMIT 0"),
        database.prepare("SELECT id FROM request_events LIMIT 0"),
        database.prepare("SELECT used FROM provider_limits LIMIT 0"),
      ]);
      ready = checks.every((check) => check.success);
    }
  } catch {
    // The deployment check returns status only.
  }
  return Response.json({ ready }, { status: ready ? 200 : 503, headers: { "Cache-Control": "private, no-store" } });
}
