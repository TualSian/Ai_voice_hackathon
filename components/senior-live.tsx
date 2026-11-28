"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import type { ApiResult, CareIntent, Language } from "@/lib/care";

type Phase = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "closing";
type Chunk = { start: number; text: string };
type Conversation = {
  peer: RTCPeerConnection;
  events: RTCDataChannel;
  abort: AbortController;
  mic?: MediaStream;
  timer?: ReturnType<typeof setTimeout>;
  delegationTimer?: ReturnType<typeof setTimeout>;
  input: Chunk[];
  lastInputAt: number;
  delegations: Set<string>;
  currentDelegation?: string;
  started: boolean;
  closing: boolean;
};

function release(conversation: Conversation) {
  conversation.abort.abort();
  clearTimeout(conversation.timer);
  clearTimeout(conversation.delegationTimer);
  conversation.mic?.getTracks().forEach((track) => track.stop());
  conversation.events.close();
  conversation.peer.close();
  conversation.input.length = 0;
}

function waitForIce(peer: RTCPeerConnection, signal: AbortSignal) {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(fail, 10000);
    function complete() {
      if (peer.iceGatheringState !== "complete") return;
      cleanup();
      resolve();
    }
    function fail() {
      cleanup();
      reject(new Error("ICE connection unavailable"));
    }
    function cleanup() {
      clearTimeout(timeout);
      peer.removeEventListener("icegatheringstatechange", complete);
      signal.removeEventListener("abort", fail);
    }
    peer.addEventListener("icegatheringstatechange", complete);
    signal.addEventListener("abort", fail, { once: true });
    if (signal.aborted) fail();
    else complete();
  });
}

async function post<T>(path: string, payload: unknown, signal: AbortSignal) {
  const response = await fetch(path, {
    method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const result = await response.json() as ApiResult<T>;
  if (!result.ok) throw new Error(result.error.message);
  if (!response.ok) throw new Error("Request unavailable");
  return result.data;
}

export default function SeniorLive({ language, configured, onDraft }: {
  language: Language;
  configured: boolean;
  onDraft: (intent: CareIntent) => void;
}) {
  const active = useRef<Conversation | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const onDraftRef = useRef(onDraft);
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState("");
  const [caption, setCaption] = useState("");
  const [inputCaption, setInputCaption] = useState("");
  const [hasAudio, setHasAudio] = useState(false);
  const zh = language === "zh";
  const pick = (en: string, chinese: string) => zh ? chinese : en;

  useEffect(() => { onDraftRef.current = onDraft; }, [onDraft]);
  useEffect(() => () => {
    const current = active.current;
    active.current = null;
    if (current) {
      if (current.events.readyState === "open" && !current.closing) {
        current.events.send(JSON.stringify({ type: "session.close" }));
      }
      release(current);
    }
  }, [language, configured]);

  function finish(current: Conversation, notice = "") {
    if (active.current !== current) return;
    active.current = null;
    release(current);
    if (audio.current) audio.current.srcObject = null;
    setPhase("idle");
    setHasAudio(false);
    setCaption("");
    setInputCaption("");
    setMessage(notice);
  }

  function stop() {
    const current = active.current;
    if (!current || current.closing) return;
    current.closing = true;
    current.mic?.getTracks().forEach((track) => track.stop());
    current.abort.abort();
    if (audio.current) audio.current.muted = true;
    if (current.started && current.events.readyState === "open") {
      setPhase("closing");
      current.events.send(JSON.stringify({ type: "session.close" }));
      clearTimeout(current.timer);
      current.timer = setTimeout(() => finish(current), 5000);
    } else finish(current);
  }

  async function start() {
    if (active.current || !configured) return;
    const failed = pick("Voice could not connect. Check the microphone permission or use the text form.", "语音连接失败。请检查麦克风权限，或使用文字表格。");
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      setMessage(failed);
      return;
    }
    const peer = new RTCPeerConnection();
    const current: Conversation = {
      peer, events: peer.createDataChannel("oai-events"), abort: new AbortController(),
      input: [], lastInputAt: 0, delegations: new Set(), started: false, closing: false,
    };
    const { events, abort } = current;
    active.current = current;
    setPhase("connecting");
    setMessage("");
    setCaption("");
    current.timer = setTimeout(() => finish(current, failed), 40000);
    const isCurrent = () => active.current === current && !current.closing;

    async function interpret(delegationId: string) {
      if (!isCurrent() || current.currentDelegation !== delegationId) return;
      const waiting = 350 - (Date.now() - current.lastInputAt);
      if (waiting > 0) {
        current.delegationTimer = setTimeout(() => void interpret(delegationId), waiting);
        return;
      }
      const utterance = current.input.toSorted((a, b) => a.start - b.start).map((chunk) => chunk.text).join("").trim().slice(-1800);
      let result: string;
      try {
        if (!utterance) throw new Error("No user transcript");
        setPhase("thinking");
        const intent = await post<CareIntent>("/api/care/interpret", { utterance, languageHint: language }, abort.signal);
        if (!isCurrent() || current.currentDelegation !== delegationId) return;
        result = intent.clarificationQuestion ?? intent.readback;
        onDraftRef.current(intent);
      } catch {
        result = pick("Please repeat your request or use the text form.", "请再说一次您的请求，或使用文字表格。");
      }
      if (isCurrent() && current.currentDelegation === delegationId && events.readyState === "open") {
        events.send(JSON.stringify({
          type: "session.commentary.append", event_id: crypto.randomUUID(), delegation_id: delegationId, content: result,
        }));
        setPhase("listening");
      }
    }

    peer.addEventListener("track", ({ track }) => {
      if (!isCurrent() || !audio.current || track.kind !== "audio") return;
      audio.current.muted = false;
      audio.current.srcObject = new MediaStream([track]);
      setHasAudio(true);
      void audio.current.play().catch(() => setMessage(pick("Select play below to hear the assistant.", "请按下方的播放按钮，收听助手。")));
    });
    peer.addEventListener("connectionstatechange", () => {
      if (peer.connectionState === "failed") finish(current, failed);
    });
    events.addEventListener("close", () => finish(current, current.closing ? "" : failed));
    events.addEventListener("message", ({ data }) => {
      if (typeof data !== "string" || active.current !== current) return;
      let event;
      try { event = JSON.parse(data); } catch { return; }
      if (event?.type === "session.closed") {
        finish(current);
        return;
      }
      if (!isCurrent()) return;
      switch (event?.type) {
        case "session.started":
          current.started = true;
          clearTimeout(current.timer);
          current.timer = setTimeout(() => {
            if (!isCurrent()) return;
            stop();
          }, 180000);
          setPhase("listening");
          break;
        case "session.input_transcript.delta":
          if (typeof event.delta === "string" && typeof event.start_ms === "number") {
            current.input.push({ start: event.start_ms, text: event.delta.slice(0, 1800) });
            if (current.input.length > 100) current.input.shift();
            setInputCaption((previous) => (previous + event.delta).slice(-400));
            current.lastInputAt = Date.now();
            setPhase("listening");
          }
          break;
        case "session.output_transcript.delta":
          if (typeof event.delta === "string") {
            setCaption((previous) => (previous + event.delta).slice(-500));
            setPhase("speaking");
          }
          break;
        case "session.delegation.created": {
          const delegationId: unknown = event.delegation?.id;
          if (event.delegation?.target !== "client" || typeof delegationId !== "string" || current.delegations.has(delegationId)) break;
          current.delegations.add(delegationId);
          current.currentDelegation = delegationId;
          clearTimeout(current.delegationTimer);
          current.delegationTimer = setTimeout(() => void interpret(delegationId), 400);
          setCaption("");
          break;
        }
        case "error":
          setMessage(pick("Voice had trouble responding. You can continue with the text form.", "语音服务遇到问题。您可以继续使用文字表格。"));
          break;
      }
    });

    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!isCurrent()) {
        mic.getTracks().forEach((track) => track.stop());
        return;
      }
      current.mic = mic;
      for (const track of mic.getAudioTracks()) peer.addTrack(track, mic);
      await peer.setLocalDescription(await peer.createOffer());
      await waitForIce(peer, abort.signal);
      const sdp = peer.localDescription?.sdp;
      if (!sdp) throw new Error("Missing SDP offer");
      const answer = await post<{ sdp: string; sessionRef: string }>("/api/voice/live/session", { sdp, language }, abort.signal);
      if (isCurrent()) await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });
    } catch {
      if (isCurrent()) finish(current, failed);
    }
  }

  const statuses = {
    idle: "",
    connecting: pick("Connecting…", "正在连接…"),
    listening: pick("Voice connected. You can speak now.", "语音已连接。现在可以说话。"),
    thinking: pick("Preparing your review…", "正在整理您的请求…"),
    speaking: pick("Voice connected.", "语音已连接。"),
    closing: pick("Ending the conversation…", "正在结束对话…"),
  };

  return (
    <div className="senior-live">
      <button className="live-action" type="button" onClick={phase === "idle" ? start : stop} disabled={!configured || phase === "closing"}>
        {phase === "idle" ? <Mic aria-hidden="true" size={22} /> : <Square aria-hidden="true" size={20} />}
        {phase === "idle" ? pick("Start voice conversation", "开始语音对话") : pick("End conversation", "结束对话")}
      </button>
      {!configured && <p>{pick("GPT Live is unavailable. You can use the text form.", "GPT Live 语音暂不可用。您可以使用文字表格。")}</p>}
      {(statuses[phase] || message) && <p role="status">{message || statuses[phase]}</p>}
      <audio ref={audio} autoPlay controls={hasAudio} hidden={!hasAudio} aria-label={pick("Assistant audio", "助手语音")} />
      {inputCaption && <p className="voice-caption" lang={language}><strong>{pick("You", "您")}</strong> {inputCaption}</p>}
      {caption && <p className="voice-caption" lang={language}><strong>{pick("Assistant", "助手")}</strong> {caption}</p>}
    </div>
  );
}
