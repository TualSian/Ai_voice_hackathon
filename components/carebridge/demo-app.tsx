"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Check, CircleHelp, HandHeart, Headphones, Languages, NotebookPen, ShieldCheck, ShoppingBasket, UserRound, Volume2 } from "lucide-react";
import type { ApiResult, CareIntent, CareRequest, Language } from "@/lib/care";
import SeniorLive from "@/components/senior-live";

type Role = "senior" | "volunteer";
type Action = "confirm" | "propose" | "accept" | "decline-offer" | "cancel";
type Details = { offerId?: string; proposedAt?: string };
type Providers = { live: boolean; responses: boolean; inworld: boolean; elevenlabs: Record<Language, boolean> };
type Context = { role: Role; language: Language; requests: CareRequest[]; providers: Providers };
type Review = { action: Action; request: CareRequest; approvalToken: string; idempotencyKey: string; details: Details };

const categories = {
  grocery_assistance: ["Grocery assistance", "买菜帮忙"],
  companionship: ["Companionship", "陪伴"],
  digital_assistance: ["Help with technology", "数码设备帮助"],
  transport_assistance: ["Transport assistance", "出行帮助"],
  other: ["Other everyday help", "其他日常帮助"],
} satisfies Record<CareIntent["category"], [string, string]>;
const windows = {
  unspecified: ["Any time", "时间不限"], morning: ["Morning", "上午"], afternoon: ["Afternoon", "下午"], evening: ["Evening", "晚上"],
} satisfies Record<CareIntent["preferredWindow"], [string, string]>;
const statuses = {
  draft: ["Ready for review", "待确认"],
  open: ["Shared with volunteer", "已分享给志愿者"],
  proposed: ["Time proposed", "志愿者提出了时间"],
  scheduled: ["Scheduled", "已安排"],
  canceled: ["Canceled", "已取消"],
} satisfies Record<CareRequest["status"], [string, string]>;
const voicesOff: Providers = { live: false, responses: false, inworld: false, elevenlabs: { en: false, zh: false } };

async function api<T>(path: string, data?: unknown, signal?: AbortSignal) {
  const response = await fetch(path, data === undefined ? { signal } : {
    method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const result = await response.json().catch(() => null) as ApiResult<T> | null;
  if (!result?.ok) throw new Error(result?.error.message ?? "Please try again.");
  return result.data;
}

function formatDate(value: string, language: Language, withTime = false) {
  const date = new Date(value.length === 10 ? value + "T00:00:00+08:00" : value);
  return new Intl.DateTimeFormat(language === "zh" ? "zh-SG" : "en-SG", {
    dateStyle: "long", ...(withTime ? { timeStyle: "short" } : {}), timeZone: "Asia/Singapore",
  }).format(date);
}

function tomorrow() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return new Date(Date.parse(today + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
}

export function DemoApp({ signedIn, entryRole, requestId }: { signedIn: boolean; entryRole?: Role; requestId?: string }) {
  const [role, setRole] = useState<Role | null>(null);
  const [language, setLanguage] = useState<Language>("zh");
  const [providers, setProviders] = useState(voicesOff);
  const [requests, setRequests] = useState<CareRequest[]>([]);
  const [selected, setSelected] = useState<string | null>(requestId ?? null);
  const [review, setReview] = useState<Review | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [voiceVisible, setVoiceVisible] = useState(true);
  const [utterance, setUtterance] = useState("");
  const [manual, setManual] = useState(false);
  const [category, setCategory] = useState<CareIntent["category"]>("grocery_assistance");
  const [date, setDate] = useState("");
  const [windowName, setWindowName] = useState<CareIntent["preferredWindow"]>("unspecified");
  const [audioUrl, setAudioUrl] = useState("");
  const pending = useRef(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const live = role === "senior";
  const locale: Language = live ? language : "en";
  const zh = locale === "zh";
  const t = (en: string, chinese: string) => zh ? chinese : en;
  const display = (pair: [string, string]) => pair[zh ? 1 : 0];
  const current = requests.find((item) => item.id === selected) ?? requests[0];
  const offer = current?.activeOffer;
  const categoryLabel = current && categories[current.category as CareIntent["category"]];
  const windowLabel = current && windows[current.preferredWindow as CareIntent["preferredWindow"]];

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    async function hydrate() {
      try {
        const context = await api<Context>("/api/care/context", undefined, controller.signal);
        if (entryRole && context.role !== entryRole) return;
        const saved = localStorage.getItem("carebridge-language");
        setLanguage(saved === "en" || saved === "zh" ? saved : context.role === "senior" ? context.language : "zh");
        setRole(context.role);
        setProviders(context.providers);
        setRequests(context.requests);
      } catch {
        // The welcome screen remains available before the first role is selected.
      }
    }
    void hydrate();
    return () => controller.abort();
  }, [signedIn, entryRole]);

  useEffect(() => { if (review) reviewHeading.current?.focus(); }, [review]);
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);

  async function run(work: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    try { await work(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Please try again."); }
    finally { pending.current = false; setBusy(false); }
  }

  function changeLanguage(next: Language) {
    setLanguage(next);
    localStorage.setItem("carebridge-language", next);
    setVoiceVisible(true);
  }

  async function refresh() {
    const context = await api<Context>("/api/care/context");
    setProviders(context.providers);
    setRequests(context.requests);
  }

  function changeRole(next: Role) {
    void run(async () => {
      setAudioUrl("");
      setReview(null);
      const nextLanguage = next === "volunteer" ? "en" : language;
      await api("/api/demo/session", { role: next, language: nextLanguage });
      const context = await api<Context>("/api/care/context");
      setRole(next);
      setProviders(context.providers);
      setRequests(context.requests);
      setSelected(requestId ?? null);
      setVoiceVisible(true);
    });
  }

  async function saveDraft(intent: CareIntent) {
    if (intent.clarificationQuestion) {
      setMessage(intent.clarificationQuestion);
      return;
    }
    const created = await api<CareRequest>("/api/requests/draft", intent);
    setSelected(created.id);
    setRequests((existing) => [created, ...existing.filter((item) => item.id !== created.id)]);
    setReview(null);
    setMessage(t("Review the draft before sharing it.", "请检查草稿，然后再分享。"));
  }

  function manualIntent(useExample = false): CareIntent {
    const chosenCategory = useExample ? "grocery_assistance" : category;
    const preferredDate = useExample ? tomorrow() : date || null;
    const preferredWindow = useExample ? "unspecified" : windowName;
    const readback = zh
      ? `您需要${categories[chosenCategory][1]}。确认后，志愿者会看到这份虚构的请求。`
      : `You are requesting ${categories[chosenCategory][0].toLowerCase()}. Confirm to share this fictional request with the volunteer.`;
    return { sourceLanguage: locale, category: chosenCategory, summaryEn: `Requests ${categories[chosenCategory][0].toLowerCase()}.`, preferredDate, preferredWindow, clarificationQuestion: null, readback };
  }

  function beginReview(request: CareRequest, action: Action, details: Details = {}) {
    void run(async () => {
      const result = await api<{ request: CareRequest; approvalToken: string }>(`/api/requests/${request.id}/review`, {
        action, expectedVersion: request.version, details,
      });
      if (result.request.version !== request.version) {
        await refresh();
        throw new Error(t("The request changed. Please review the updated details.", "请求已更新，请检查新的详情。"));
      }
      setReview({ ...result, action, details, idempotencyKey: crypto.randomUUID() });
    });
  }

  function commit() {
    if (!review) return;
    void run(async () => {
      const { action, details, request, approvalToken, idempotencyKey } = review;
      const updated = await api<CareRequest>(`/api/requests/${request.id}/${action}`, {
        expectedVersion: request.version, approvalToken, idempotencyKey, ...details,
      });
      setReview(null);
      setAudioUrl("");
      setSelected(updated.id);
      setRequests((items) => items.map((item) => item.id === updated.id ? updated : item));
      setMessage(display(statuses[updated.status]));
    });
  }

  function play(request: CareRequest, kind: "brief" | "offer-audio") {
    void run(async () => {
      setVoiceVisible(false);
      setAudioUrl("");
      const response = await fetch(`/api/requests/${request.id}/${kind}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "brief" ? {} : { offerId: request.activeOffer?.id, expectedVersion: request.version, language: request.sourceLanguage }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as ApiResult<never> | null;
        throw new Error(result?.ok === false ? result.error.message : "Audio could not be played.");
      }
      setAudioUrl(URL.createObjectURL(await response.blob()));
    });
  }

  const reviewLabels: Record<Action, [string, string]> = {
    confirm: ["Confirm and share", "确认并分享"], propose: ["Send reviewed offer", "发送已确认的提议"],
    accept: ["Accept this exact offer", "接受这个时间"], "decline-offer": ["Decline this time", "拒绝这个时间"],
    cancel: ["Cancel this request", "取消此请求"],
  };

  return (
    <div className="care-shell" lang={locale}>
      <a href="#care-main" className="skip-link">{t("Skip to content", "跳到主要内容")}</a>
      <header className="care-header">
        <div className="care-header-inner">
          <Link className="care-brand" href="/" onClick={role ? (event) => {
            event.preventDefault();
            setAudioUrl(""); setReview(null); setRole(null); setSelected(null); setMessage("");
          } : undefined}><span className="brand-icon"><HandHeart size={22} aria-hidden="true" /></span> CareBridge <span className="brand-ai">AI</span></Link>
          <div className="header-actions">
            <span className="demo-label"><ShieldCheck size={16} aria-hidden="true" /> {t("Fictional demo", "虚构演示")}</span>
            {role && <button className="care-button compact outline" disabled={busy} onClick={() => changeRole(live ? "volunteer" : "senior")}>
              {live ? t("Switch to Priya", "切换至 Priya") : "Switch to Auntie Lim"}
            </button>}
          </div>
        </div>
      </header>

      {!role ? (
        <main id="care-main" className="care-welcome">
          <section className="care-hero">
            <div className="hero-content">
              <p className="hero-tag"><HandHeart size={18} aria-hidden="true" /> Community care in Singapore</p>
              <h1>Different Languages,<br />Shared Humanity.</h1>
              <p className="hero-summary">Ask for everyday help in your own language. Review each request and agree on a time together.</p>
            </div>
            <div className="hero-example" aria-label="Example request">
              <span className="hero-example-icon"><ShoppingBasket size={21} aria-hidden="true" /></span>
              <div><p lang="zh">我明天需要有人帮我买菜。</p><p>I need help buying groceries tomorrow.</p></div>
            </div>
          </section>
          <section className="care-panel choose-panel">
            <h2>Choose a demo role</h2>
            <p>Try both roles to follow the same care request.</p>
            {signedIn ? <>
              <div className="role-choices">
                <button className="role-choice" disabled={busy} onClick={() => changeRole("senior")}>
                  <span className="role-icon"><UserRound size={23} aria-hidden="true" /></span><span><strong>Auntie Lim</strong><small>Ask for help</small></span>
                </button>
                <button className="role-choice" disabled={busy} onClick={() => changeRole("volunteer")}>
                  <span className="role-icon volunteer"><HandHeart size={23} aria-hidden="true" /></span><span><strong>Priya</strong><small>Offer to help</small></span>
                </button>
              </div>
              <label className="care-field">Senior language<select value={language} onChange={(event) => changeLanguage(event.target.value as Language)}><option value="zh">Mandarin · 中文</option><option value="en">English</option></select></label>
            </> : <a className="care-button primary" href="/signin-with-chatgpt?return_to=/" target="_top">Continue with ChatGPT</a>}
            {message && <p className="care-feedback" role="status">{message}</p>}
            <p className="privacy-note"><ShieldCheck size={18} aria-hidden="true" /> Use fictional information only. This demo is for non-emergency community help.</p>
          </section>
        </main>
      ) : (
        <main id="care-main" className={`care-workspace ${live ? "senior-workspace" : ""}`}>
          <div className="workspace-intro">
            <div><p className="workspace-subtitle">{live ? t("Senior view", "长者界面") : "Volunteer view"}</p><h1>{live ? t("Hello, Auntie Lim", "您好，林阿姨") : "Hello, Priya"}</h1></div>
            <div className="workspace-tools">
              {live && <label className="language-control"><Languages size={20} aria-hidden="true" /><span className="sr-only">{t("Language", "语言")}</span><select value={language} onChange={(event) => changeLanguage(event.target.value as Language)}><option value="zh">中文</option><option value="en">English</option></select></label>}
              <button className="care-button compact outline" disabled={busy} onClick={() => { setReview(null); void run(refresh); }}>{t("Refresh requests", "刷新请求")}</button>
            </div>
          </div>
          {message && <p className="care-feedback" role="status">{message}</p>}
          <div className="care-grid">
            <div className="care-stack">
              {live && <section className="care-panel request-start">
                <div className="section-title"><span className="section-icon"><NotebookPen size={22} aria-hidden="true" /></span><h2>{t("Ask for help", "需要什么帮助？")}</h2></div>
                <p>{t("Tell us what everyday help you need. You can review the details before sharing.", "请告诉我们您需要什么日常帮助。您可以先检查详情，再决定是否分享。")}</p>
                {voiceVisible ? <SeniorLive key={language} language={language} configured={providers.live} onDraft={(intent) => { void run(() => saveDraft(intent)); }} />
                  : <button className="care-button outline" onClick={() => { setAudioUrl(""); setVoiceVisible(true); }}>{t("Show voice options", "显示语音选项")}</button>}
                {providers.live && <p className="field-note">{t("The AI voice conversation sends microphone audio to OpenAI. Only the reviewed details become part of the request.", "AI 语音对话会把麦克风音频发送给 OpenAI。请求只保留您审核的详情。")}</p>}
                {providers.responses && <form className="care-field" onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => saveDraft(await api<CareIntent>("/api/care/interpret", { utterance, languageHint: language })));
                }}>
                  <label htmlFor="utterance">{t("Type your request", "输入您的请求")}</label>
                  <textarea id="utterance" maxLength={1800} value={utterance} onChange={(event) => setUtterance(event.target.value)} placeholder={t("I need help buying groceries tomorrow.", "我明天需要有人帮我买菜。")} />
                  <button className="care-button primary" disabled={busy || !utterance.trim()}>{t("Prepare a draft", "整理请求草稿")}</button>
                </form>}
                <div className="care-actions">
                  <button className="care-button outline" aria-expanded={manual} onClick={() => setManual(!manual)}>{t("Use the request form", "使用请求表格")}</button>
                  <button className="care-button text-button" disabled={busy} onClick={() => void run(() => saveDraft(manualIntent(true)))}>{t("Try the grocery example", "试用买菜示例")}</button>
                </div>
                {manual && <form className="manual-fields" onSubmit={(event) => { event.preventDefault(); void run(() => saveDraft(manualIntent())); }}>
                  <label className="care-field">{t("Type of help", "帮助类型")}<select value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>{Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{display(label)}</option>)}</select></label>
                  <label className="care-field">{t("Preferred date", "希望日期")}<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
                  <label className="care-field">{t("Preferred time", "希望时间")}<select value={windowName} onChange={(event) => setWindowName(event.target.value as typeof windowName)}>{Object.entries(windows).map(([key, label]) => <option key={key} value={key}>{display(label)}</option>)}</select></label>
                  <button className="care-button primary" disabled={busy}>{t("Prepare a draft", "整理请求草稿")}</button>
                </form>}
                <p className="privacy-note"><CircleHelp size={18} aria-hidden="true" /> {t("Speak only about the fictional demo. In Singapore, call 995 for medical or fire emergencies or 999 for police.", "请只使用虚构信息。在新加坡，医疗或火灾紧急情况请拨 995，报警请拨 999。")}</p>
              </section>}
              <section className="care-panel">
                <div className="section-title"><span className="section-icon"><ShoppingBasket size={22} aria-hidden="true" /></span><h2>{live ? t("My requests", "我的请求") : "Care requests"}</h2></div>
                {requests.length ? <ul className="request-list">{requests.map((request) => <li key={request.id}>
                  <button className="request-row" type="button" aria-pressed={current?.id === request.id} disabled={busy} onClick={() => {
                    setSelected(request.id); setAudioUrl(""); setReview(null); setMessage("");
                  }}>
                    <span><strong>{display(categories[request.category as CareIntent["category"]] ?? categories.other)}</strong>
                    <small>{live ? (request.preferredDate ? formatDate(request.preferredDate, locale) : t("Flexible date", "日期不限")) : request.seniorAlias}</small></span>
                    <span className={`care-status ${request.status}`}>{display(statuses[request.status])}</span>
                  </button>
                </li>)}</ul> : <p className="empty-state">{live ? t("Your requests will appear here.", "您的请求会显示在这里。") : "No shared requests yet. Switch to Auntie Lim to create one."}</p>}
              </section>
            </div>
            <section className="care-panel detail-panel" aria-label={t("Request details", "请求详情")}>
              {current ? <>
                <span className={`care-status ${current.status}`}>{display(statuses[current.status])}</span>
                <h2>{display(categoryLabel || categories.other)}</h2>
                {!live && <p>{current.summaryEn}</p>}
                <dl className="care-facts">
                  <div><dt>{t("Preferred date", "希望日期")}</dt><dd>{current.preferredDate ? formatDate(current.preferredDate, locale) : t("Flexible date", "日期不限")}</dd></div>
                  <div><dt>{t("Preferred time", "希望时间")}</dt><dd>{display(windowLabel || windows.unspecified)}</dd></div>
                  {!live && <div><dt>Request language</dt><dd>{current.sourceLanguage === "zh" ? "Mandarin" : "English"}</dd></div>}
                </dl>
                {!review && current.status === "draft" && live && <>
                  <p className="review-notice">{current.readback || t("Share the displayed details with the volunteer when you are ready.", "请在准备好后，与志愿者分享以上详情。")}</p>
                  <button className="care-button primary" disabled={busy} onClick={() => beginReview(current, "confirm")}>{t("Review sharing", "检查分享内容")}</button>
                </>}
                {!review && current.status === "open" && !live && <>
                  <button className="care-button outline" disabled={busy || !providers.inworld} onClick={() => play(current, "brief")}><Headphones size={20} aria-hidden="true" /> Hear Inworld briefing</button>
                  {!providers.inworld && <p className="field-note">Inworld audio is unavailable. The request details are shown above.</p>}
                  <form className="proposal-form" key={current.id} onSubmit={(event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    beginReview(current, "propose", { proposedAt: `${fields.get("offerDate")}T${fields.get("offerTime")}:00+08:00` });
                  }}>
                    <div className="proposal-fields">
                      <label className="care-field">Date in Singapore<input name="offerDate" type="date" defaultValue={current.preferredDate ?? ""} required /></label>
                      <label className="care-field">Time in Singapore<input name="offerTime" type="time" required /></label>
                    </div>
                    <button className="care-button primary" type="submit" disabled={busy}>Review time proposal</button>
                  </form>
                </>}
                {current.status === "proposed" && offer && <>
                  <div className="offer-note" lang={current.sourceLanguage}><CalendarDays size={23} aria-hidden="true" /><div><strong>{formatDate(offer.proposedAt, current.sourceLanguage, true)}</strong><p>{offer.localizedText}</p></div></div>
                  {!review && live && <>
                    <button className="care-button outline" disabled={busy || !providers.elevenlabs[current.sourceLanguage]} onClick={() => play(current, "offer-audio")}><Volume2 size={20} aria-hidden="true" /> {t("Listen to the offer", "收听时间提议")}</button>
                    {!providers.elevenlabs[current.sourceLanguage] && <p className="field-note">{t("ElevenLabs audio is unavailable. The exact offer is shown above.", "ElevenLabs 语音暂不可用。您可以阅读上面的时间提议。")}</p>}
                    <div className="care-actions"><button className="care-button primary" disabled={busy} onClick={() => beginReview(current, "accept", { offerId: offer.id })}>{t("Review acceptance", "检查并接受")}</button>
                      <button className="care-button outline" disabled={busy} onClick={() => beginReview(current, "decline-offer", { offerId: offer.id })}>{t("Decline time", "拒绝这个时间")}</button></div>
                  </>}
                  {!live && <p>{t("Waiting for Auntie Lim to review the offered time.", "等待林阿姨确认时间。")}</p>}
                </>}
                {current.status === "scheduled" && current.scheduledAt && <div className="offer-note">
                  <Check size={23} aria-hidden="true" /><div><strong>{formatDate(current.scheduledAt, locale, true)} · {current.assignedVolunteerAlias}</strong><p>{t("The time has been agreed. The request is awaiting assistance.", "双方已同意这个时间，正在等待志愿者提供帮助。")}</p></div>
                </div>}
                {audioUrl && <div className="audio-control"><audio ref={audioRef} src={audioUrl} controls autoPlay aria-label={t("Care message audio", "关怀语音消息")} /><button className="care-button compact outline" onClick={() => { audioRef.current?.pause(); setAudioUrl(""); }}>{t("Stop audio", "停止播放")}</button></div>}
                {review && <section className="explicit-review">
                  <h3 ref={reviewHeading} tabIndex={-1}>{t("Review your decision", "检查您的决定")}</h3>
                  {review.details.proposedAt && <p><strong>{formatDate(review.details.proposedAt, locale, true)}</strong> · Singapore time</p>}
                  {(review.action === "accept" || review.action === "decline-offer") && review.request.activeOffer && <p lang={review.request.sourceLanguage}>{review.request.activeOffer.localizedText}</p>}
                  {review.action === "confirm" && <p>{t("The volunteer will see the request type, timing and English summary.", "志愿者将看到帮助类型、时间和英文摘要。")}</p>}
                  {review.action === "cancel" && <p>{t("The request will close. Any offered time will be released.", "这个请求将关闭，志愿者提出的时间将被取消。")}</p>}
                  <div className="care-actions"><button className="care-button primary" disabled={busy} onClick={commit}>{display(reviewLabels[review.action])}</button>
                    <button className="care-button outline" disabled={busy} onClick={() => setReview(null)}><ArrowLeft size={17} aria-hidden="true" /> {t("Go back", "返回")}</button></div>
                </section>}
                {!review && live && current.status !== "canceled" && <button className="care-button text-button" disabled={busy} onClick={() => beginReview(current, "cancel")}>{t("Cancel request", "取消请求")}</button>}
              </> : <div className="empty-state"><CalendarDays size={29} aria-hidden="true" /><h2>{t("Request details", "请求详情")}</h2><p>{live ? t("Prepare or select a request to review it here.", "请创建或选择请求以查看详情。") : "Select a shared request to review the details and propose a time."}</p></div>}
            </section>
          </div>
        </main>
      )}
      <footer className="care-footer">{t("CareBridge AI · Different Languages, Shared Humanity", "CareBridge AI · 不同语言，同样关怀")}</footer>
    </div>
  );
}
