const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>CareBridge AI</title>
<style>body{max-width:42rem;margin:12vh auto;padding:1.5rem;font:1.125rem system-ui;color:#123f35;background:#f5f8f5}button{padding:1rem;font:inherit;color:white;background:#123f35;border:0;border-radius:.75rem}</style>
<main><h1>CareBridge AI</h1><p>Different Languages, Shared Humanity</p><p>Private readiness check for the fictional demo. The microphone check stops immediately after permission is granted.</p><button type="button">Check microphone</button><p role="status"></p></main>
<script>document.querySelector('button').onclick=async()=>{const status=document.querySelector('[role=status]');try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});const tracks=stream.getTracks();tracks.forEach(track=>track.stop());status.textContent=tracks.every(track=>track.readyState==='ended')?'Microphone permission granted and microphone released.':'The microphone could not be released.';}catch{status.textContent='Microphone unavailable. Check browser permissions.';}};</script></html>`;
export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/readiness") {
      if (!request.headers.has("oai-authenticated-user-id")) return new Response(null, { status: 401 });
      const d1 = await env.DB?.prepare("SELECT 1 AS ready").first();
      return Response.json({ secureContext: new URL(request.url).protocol === "https:", identity: true, database: d1?.ready === 1 }, {headers: {"Cache-Control": "no-store"}});
    }
    if (pathname !== "/") return new Response(null, {status: 404});
    return new Response(page, {headers: {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"}});
  }
};
