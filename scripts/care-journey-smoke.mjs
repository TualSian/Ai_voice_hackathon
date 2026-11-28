import assert from "node:assert/strict";

const origin = new URL(process.argv[2] || "http://127.0.0.1:5177").origin;
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, "Use a loopback Vinext preview.");
const auth = await fetch(`${origin}/signin-with-chatgpt?return_to=/`, { redirect: "manual" });
assert.equal(auth.status, 302, "Expected the Sites development sign-in.");
const authCookie = cookie(auth);

function cookie(response) {
  const value = response.headers.getSetCookie()[0]?.split(";", 1)[0];
  assert.ok(value, "Expected a session cookie.");
  return value;
}

async function call(session, path, data, expectedStatus = 200) {
  const response = await fetch(`${origin}${path}`, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      ...(session ? { Cookie: session } : {}),
      ...(data === undefined ? {} : { "Content-Type": "application/json", Origin: origin }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const json = await response.json();
  const allowed = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
  assert.ok(allowed.includes(response.status), `${path} returned ${response.status} instead of ${allowed.join(" or ")}: ${JSON.stringify(json)}`);
  assert.equal(json.ok, response.status < 400, path);
  return { response, data: json.data };
}

async function demo(role, language) {
  const { response } = await call(authCookie, "/api/demo/session", { role, language });
  return `${authCookie}; ${cookie(response)}`;
}

async function review(session, request, action, details = {}) {
  const { data } = await call(session, `/api/requests/${request.id}/review`, { action, expectedVersion: request.version, details });
  return { expectedVersion: request.version, approvalToken: data.approvalToken, idempotencyKey: crypto.randomUUID(), ...details };
}

await call(null, "/api/requests", undefined, 401);
const senior = await demo("senior", "zh");
const volunteer = await demo("volunteer", "en");
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const date = new Date(Date.parse(`${today}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const { data: draft } = await call(senior, "/api/requests/draft", {
  sourceLanguage: "zh", category: "grocery_assistance", summaryEn: "Fictional request for help buying groceries.",
  preferredDate: date, preferredWindow: "unspecified", clarificationQuestion: null,
  readback: "我需要有人帮我买菜。确认后，志愿者可以看到这份虚构的请求。",
});
assert.equal(draft.status, "draft");
const requestPath = `/api/requests/${draft.id}`;
await call(volunteer, requestPath, undefined, 404);
await call(volunteer, `${requestPath}/review`, { action: "confirm", details: {} }, 403);
const confirmation = await review(senior, draft, "confirm");
const { data: open } = await call(senior, `${requestPath}/confirm`, confirmation);
assert.equal(open.status, "open");
assert.equal(open.version, draft.version + 1);
assert.deepEqual((await call(senior, `${requestPath}/confirm`, confirmation)).data, open);
assert.equal((await call(volunteer, requestPath)).data.id, draft.id);

const proposedAt = `${date}T15:00:00+08:00`;
const proposal = await review(volunteer, open, "propose", { proposedAt });
await call(volunteer, `${requestPath}/propose`, { ...proposal, proposedAt: `${date}T16:00:00+08:00` }, 409);
const competing = await review(volunteer, open, "propose", { proposedAt });
const race = await Promise.all([proposal, competing].map((payload) => call(volunteer, `${requestPath}/propose`, payload, [200, 409])));
assert.deepEqual(race.map(({ response }) => response.status).sort(), [200, 409]);
const winner = race.findIndex(({ response }) => response.ok);
const offered = race[winner].data;
assert.equal(offered.status, "proposed");
assert.equal(offered.version, open.version + 1);
assert.equal(offered.assignedVolunteerAlias, null);
assert.equal(Date.parse(offered.activeOffer.proposedAt), Date.parse(proposedAt));
assert.deepEqual((await call(volunteer, `${requestPath}/propose`, [proposal, competing][winner])).data, offered);
await call(senior, `${requestPath}/offer-audio`, { offerId: offered.activeOffer.id, expectedVersion: open.version, language: "zh" }, 409);

const decline = await review(senior, offered, "decline-offer", { offerId: offered.activeOffer.id });
const { data: reopened } = await call(senior, `${requestPath}/decline-offer`, decline);
assert.equal(reopened.status, "open");
assert.equal(reopened.activeOffer, null);
assert.deepEqual((await call(senior, `${requestPath}/decline-offer`, decline)).data, reopened);
const secondProposal = await review(volunteer, reopened, "propose", { proposedAt });
const { data: secondOffer } = await call(volunteer, `${requestPath}/propose`, secondProposal);
assert.notEqual(secondOffer.activeOffer.id, offered.activeOffer.id);
const acceptance = await review(senior, secondOffer, "accept", { offerId: secondOffer.activeOffer.id });
await call(senior, `${requestPath}/accept`, { ...acceptance, offerId: crypto.randomUUID() }, 409);
const { data: scheduled } = await call(senior, `${requestPath}/accept`, acceptance);
assert.equal(scheduled.id, draft.id);
assert.equal(scheduled.status, "scheduled");
assert.equal(scheduled.assignedVolunteerAlias, "Priya");
assert.equal(Date.parse(scheduled.scheduledAt), Date.parse(proposedAt));
assert.deepEqual((await call(senior, `${requestPath}/accept`, acceptance)).data, scheduled);
assert.deepEqual((await call(await demo("senior", "zh"), requestPath)).data, scheduled);
assert.equal((await call(volunteer, requestPath)).data.status, "scheduled");
console.log("Care journey passed: protected draft, exact proposal and acceptance, safe retries and persisted schedule.");
