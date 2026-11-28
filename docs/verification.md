# CareBridge AI verification

28 November 2026, Singapore

| Check | Observed result |
| --- | --- |
| ChatGPT Sites over HTTPS | The initial owner-only scaffold displayed the platform sign-in gate. The published Site uses the current public landing-page setting and requires ChatGPT sign-in for care requests. |
| Sites D1 | The hosted Worker queried the native request, audit and provider-limit tables. The local D1 workflow exercised request and offer writes across both demo roles. |
| Browser care journey | In a local browser, Auntie Lim shared a fictional Mandarin grocery request. Priya reviewed and proposed 3 pm Singapore time. Auntie Lim reviewed and accepted the exact offer. Reloading showed the same scheduled request. |
| Request integrity | The local HTTP check covered unauthenticated access, volunteer access to an unapproved draft, two competing proposals, changed proposal and approval details, stale offer audio, decline, re-proposal and retries. |
| GPT Live | Real WebRTC negotiation succeeded in English and Mandarin through the hosted provider adapter using synthesised grocery-request speech as input. Both runs received assistant audio, input and output transcript events, and a client delegation event. |
| OpenAI Responses | The hosted adapter returned structured grocery intent in English and Mandarin. It resolved tomorrow to 29 November in Singapore and preserved the unspecified time. |
| Inworld | The hosted adapter returned a decodable MP3 of an English volunteer briefing. The volunteer uses the form to propose and confirm a time. |
| ElevenLabs | The hosted adapter returned decodable MP3s of an English and a Mandarin 3 pm offer. The default stock voice was used for each language. |

The voice checks used fictional synthetic input and separate hosted provider checks. A signed-in hosted browser run covering a physical microphone and the complete voice-led request remains to be verified. The demo records scheduling and leaves delivery outside this workflow.
