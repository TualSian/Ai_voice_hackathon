import { env } from "cloudflare:workers";
import { careError } from "./care";

const requestsPerMinute = { live: 3, interpret: 8, briefing: 6, offer: 6 };

export async function providerLimit(workspaceId: string, operation: keyof typeof requestsPerMinute) {
  if (!env.DB) return careError("UNAVAILABLE", "Voice services are temporarily unavailable.", true, 503);
  const minute = Math.floor(Date.now() / 60_000);
  const reservation = await env.DB.prepare(`
    INSERT INTO provider_limits (workspace_id, operation, minute, used)
    VALUES (?, ?, ?, 1)
    ON CONFLICT (workspace_id, operation) DO UPDATE SET
      used = CASE WHEN excluded.minute > provider_limits.minute THEN 1 ELSE provider_limits.used + 1 END,
      minute = MAX(excluded.minute, provider_limits.minute)
    WHERE excluded.minute > provider_limits.minute OR provider_limits.used < ?
    RETURNING used
  `).bind(workspaceId, operation, minute, requestsPerMinute[operation]).first<{ used: number }>();
  return reservation ? null : careError("RATE_LIMITED", "Too many voice requests. Wait a moment or continue with text.", true, 429);
}
