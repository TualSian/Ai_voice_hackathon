declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    OPENAI_API_KEY?: string;
    OPENAI_LIVE_MODEL?: string;
    OPENAI_RESPONSES_MODEL?: string;
    INWORLD_API_KEY?: string;
    INWORLD_MODEL?: string;
    INWORLD_VOICE_ID?: string;
    ELEVENLABS_API_KEY?: string;
    ELEVENLABS_TTS_MODEL?: string;
    ELEVENLABS_VOICE_EN?: string;
    ELEVENLABS_VOICE_ZH?: string;
    CAREBRIDGE_READINESS_SECRET?: string;
  }
}
