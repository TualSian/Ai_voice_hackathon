import { env } from "cloudflare:workers";
import { z } from "zod";
import { careError, careOk, hash, sgDate } from "@/lib/care";
import { exchangeLive, interpretCare, inworldBrief, offerSpeech, ProviderFailure } from "@/lib/providers";

const probe = z.discriminatedUnion("check", [
  z.object({ check: z.literal("response"), language: z.enum(["en", "zh"]) }),
  z.object({ check: z.literal("live"), language: z.enum(["en", "zh"]), sdp: z.string().startsWith("v=0").max(36000) }),
  z.object({ check: z.literal("offer"), language: z.enum(["en", "zh"]) }),
  z.object({ check: z.literal("brief") }),
  z.object({ check: z.literal("network") }),
]);

export async function POST(request: Request) {
  const secret = env.CAREBRIDGE_READINESS_SECRET;
  const supplied = request.headers.get("Authorization");
  const proof = supplied?.startsWith("Bearer ") ? supplied.slice(7) : "";
  if (!secret || !proof || await hash(secret) !== await hash(proof)) return new Response(null, { status: 404 });
  const parsed = probe.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return careError("INVALID_INPUT", "Choose a valid fictional readiness check.");
  const data = parsed.data;
  try {
    switch (data.check) {
      case "network": {
        const results = await Promise.all(["https://api.openai.com/v1/models", "https://api.inworld.ai", "https://api.elevenlabs.io/v1/models"].map(async (url) => {
          const host = new URL(url).host;
          try {
            const response = await fetch(url, { redirect: "manual" });
            await response.body?.cancel();
            return { host, status: response.status };
          } catch (error) {
            // These destinations are fixed public URLs and carry no credentials.
            return { host, failure: error instanceof Error ? error.message : "Unknown" };
          }
        }));
        return careOk({ timeout: typeof AbortSignal.timeout, results });
      }
      case "live":
        return careOk(await exchangeLive(data.sdp, data.language));
      case "response":
        return careOk(await interpretCare(data.language === "zh" ? "我明天需要有人帮我买菜。" : "I need help buying groceries tomorrow.", data.language, sgDate()));
      case "offer":
        return await offerSpeech(data.language === "zh"
          ? "林阿姨，Priya 提议明天下午三点帮您买菜。请确认或拒绝这个提议。"
          : "Auntie Lim, Priya proposes to help buy groceries tomorrow at three pm. Please accept or decline the offer.", data.language);
      case "brief":
        return await inworldBrief("Fictional CareBridge request. Auntie Lim is asking for help buying groceries tomorrow. The preferred time is flexible.");
    }
  } catch (error) {
    if (error instanceof ProviderFailure) return careError(error.status === 502 ? "PROVIDER_ERROR" : "UNAVAILABLE", error.message, true, error.status);
    return careError("UNAVAILABLE", "The provider readiness check could not finish.", true, 503);
  }
}
