import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
process.env.JWT_SECRET = 'test-secret-for-jwt-0123456789'; process.env.WA_RELAY_SECRET = 'relay-secret-for-tests-0123456789'; process.env.NODE_ENV = 'test';
delete process.env.META_APP_SECRET; delete process.env.WA_SIGNUP_KEY; delete process.env.META_WEBHOOK_VERIFY_TOKEN;

const { kv, _reset } = await import('./kv-mock.mjs');
const { generateKey } = await import('../lib/license.js');
const start = await import('../app/api/wa-signup/start/route.js');
const complete = await import('../app/api/wa-signup/complete/route.js');
const claim = await import('../app/api/wa-signup/claim/route.js');
const reg = await import('../app/api/wa-relay/register/route.js');
const pull = await import('../app/api/wa-relay/pull/route.js');
const hook = await import('../app/api/wa-relay/hook/[id]/route.js');
const glob = await import('../app/api/wa-relay/global/route.js');

const MID = 'A1B2C3D4E5F60718';
const KEY = generateKey({ machineId: MID, expiryTs: Math.floor(Date.now() / 1000) + 86400 * 365, deviceLimit: 1 });
const req = (url, { method = 'POST', body, headers = {}, raw } = {}) => new Request('http://localhost' + url, { method, headers: { 'content-type': 'application/json', ...headers }, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined });
const call = async (fn, r) => { const res = await fn(r); const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch {} return { status: res.status, json: j, text }; };
const SECRET = 'app-secret-for-tests-abcdef012345'; const SIGNKEY = 'signup-key-for-tests-0123456789abcdef-xx';
const TOKEN = 'EAAbusinesstokenfortestsABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const claimSecret = crypto.randomBytes(32).toString('hex'); const claimHash = crypto.createHash('sha256').update(claimSecret).digest('hex');

let graphCalls; let graphMode;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url)); const path = u.pathname.replace(/^\/v[\d.]+\//, ''); const m = opts.method || 'GET'; graphCalls.push({ path, m, auth: (opts.headers || {}).Authorization || null, query: Object.fromEntries(u.searchParams), body: opts.body ? JSON.parse(opts.body) : null });
    const J = (b, status = 200) => ({ ok: status < 400, status, json: async () => b });
    if (path === 'oauth/access_token') return graphMode === 'badcode' ? J({ error: { message: 'This authorization code has expired.', code: 100 } }, 400) : J({ access_token: TOKEN });
    if (path === '1111111/phone_numbers') return J({ data: [{ id: graphMode === 'wrongphone' ? '9999999' : '2222222' }] });
    if (path === '1111111/subscribed_apps') return J({ success: true });
    if (path === '2222222/register') return graphMode === 'noregister' ? J({ error: { message: 'Phone number is already registered with a different PIN.', code: 133005 } }, 400) : J({ success: true });
    return J({ error: { message: 'unexpected ' + path } }, 404);
};
const on = () => { process.env.META_APP_SECRET = SECRET; process.env.WA_SIGNUP_KEY = SIGNKEY; };
const off = () => { delete process.env.META_APP_SECRET; delete process.env.WA_SIGNUP_KEY; delete process.env.META_WEBHOOK_VERIFY_TOKEN; };

test.beforeEach(async () => { _reset(); graphCalls = []; graphMode = 'ok'; off(); await kv.set(`license:${KEY}`, { key: KEY, licenseMode: 'desktop', revoked: false, clientName: 'Acme', features: { officialApi: true } }); });

const begin = async (over = {}) => { const r = await call(start.POST, req('/', { body: { licenseKey: KEY, machineId: MID, claimHash, ...over } })); return r; };
const finish = (state, over = {}) => call(complete.POST, req('/', { body: { state, code: 'AQDabcdefghijklmnop', wabaId: '1111111', phoneNumberId: '2222222', ...over } }));
const collect = (state, over = {}) => call(claim.POST, req('/', { body: { licenseKey: KEY, machineId: MID, state, claimSecret, ...over } }));

test('signup: everything is OFF (404) until the App Secret and a signup key are configured', async () => {
    assert.equal((await begin()).status, 404);
    process.env.META_APP_SECRET = SECRET; assert.equal((await begin()).status, 404);                    // key still missing
    process.env.WA_SIGNUP_KEY = 'too-short'; assert.equal((await begin()).status, 404);
    on(); assert.equal((await begin()).status, 200);
    off(); assert.equal((await finish('x'.repeat(32))).status, 404); assert.equal((await collect('x'.repeat(32))).status, 404);
});

test('signup: start needs a real license, a plan with Official API and a well-formed claim hash; the link carries only a one-time reference', async () => {
    on();
    assert.equal((await begin({ machineId: 'FFFFFFFFFFFFFFFF' })).status, 403); assert.equal((await begin({ claimHash: 'nope' })).status, 400);
    await kv.set(`license:${KEY}`, { key: KEY, licenseMode: 'desktop', features: { officialApi: false } }); assert.equal((await begin()).status, 403);
    await kv.set(`license:${KEY}`, { key: KEY, licenseMode: 'desktop', features: { officialApi: true } });
    const r = await begin(); assert.equal(r.status, 200); assert.match(r.json.state, /^[A-Za-z0-9_-]{32}$/); assert.match(r.json.url, /\/connect\?state=/);
    const rec = await kv.get(`wasu:${r.json.state}`); assert.equal(rec.st, 'pending'); assert.equal(rec.h, claimHash); assert.ok(!JSON.stringify(rec).includes(claimSecret));   // only the hash is stored
});

test('signup: full flow. Code exchange + WABA check + subscribe + register on the server; token parked ENCRYPTED; handed over once, then gone', async () => {
    on(); const { json: { state } } = await begin();
    assert.deepEqual((await collect(state)).json, { ok: true, status: 'pending' });
    const f = await finish(state); assert.equal(f.status, 200, f.text);
    const ex = graphCalls.find((c) => c.path === 'oauth/access_token'); assert.equal(ex.query.client_id, '1632036307786250'); assert.equal(ex.query.client_secret, SECRET); assert.equal(ex.query.code, 'AQDabcdefghijklmnop');
    assert.ok(graphCalls.find((c) => c.path === '1111111/subscribed_apps' && c.m === 'POST' && c.auth === 'Bearer ' + TOKEN));
    const rg = graphCalls.find((c) => c.path === '2222222/register'); assert.equal(rg.body.messaging_product, 'whatsapp'); assert.match(rg.body.pin, /^\d{6}$/);
    const rec = await kv.get(`wasu:${state}`); assert.equal(rec.st, 'ready'); const dump = JSON.stringify(rec); assert.ok(!dump.includes(TOKEN) && !dump.includes(rg.body.pin), 'token and pin must not be readable at rest');
    assert.equal((await collect(state, { claimSecret: 'x'.repeat(64) })).status, 404);                  // wrong secret learns nothing
    assert.equal((await collect(state, { machineId: 'FFFFFFFFFFFFFFFF' })).status, 403);
    const c = await collect(state); assert.equal(c.status, 200); assert.equal(c.json.status, 'ready'); assert.equal(c.json.accessToken, TOKEN); assert.equal(c.json.pin, rg.body.pin);
    assert.equal(c.json.wabaId, '1111111'); assert.equal(c.json.phoneNumberId, '2222222'); assert.equal(c.json.registerError, null);
    assert.equal(await kv.get(`wasu:${state}`), null);                                                  // deleted at hand-over
    assert.equal((await collect(state)).status, 404);
});

test('signup: a link works once; unknown/expired references and malformed input are refused without calling Meta', async () => {
    on(); const { json: { state } } = await begin();
    for (const bad of [{ state: 'short' }, { code: 'x' }, { wabaId: 'abc' }, { phoneNumberId: '12' }]) assert.equal((await finish(state, bad)).status, 400);
    assert.equal(graphCalls.length, 0);
    assert.equal((await finish('A'.repeat(32))).status, 404);
    assert.equal((await finish(state)).status, 200); assert.equal((await finish(state)).status, 409);       // single use
});

test('signup: failures are reported to the app and cleaned up; a failed registration still hands over the token with the reason', async () => {
    on(); graphMode = 'badcode'; let s = (await begin()).json.state;
    const f = await finish(s); assert.equal(f.status, 502); assert.match(f.json.error, /expired/);
    const c = await collect(s); assert.equal(c.json.status, 'failed'); assert.match(c.json.error, /expired/); assert.equal(await kv.get(`wasu:${s}`), null);
    graphMode = 'wrongphone'; s = (await begin()).json.state; assert.equal((await finish(s)).status, 502); assert.match((await collect(s)).json.error, /not on the WhatsApp account/);
    assert.ok(!graphCalls.some((x) => x.path.endsWith('/subscribed_apps')), 'never subscribe a WABA that does not own the number');
    graphMode = 'noregister'; s = (await begin()).json.state; assert.equal((await finish(s)).status, 200);
    const r = await collect(s); assert.equal(r.json.status, 'ready'); assert.match(r.json.registerError, /already registered/); assert.equal(r.json.accessToken, TOKEN);
});

test('relay trust: only the shared endpoint (which verifies the signature on the server) marks events as verified', async () => {
    on(); process.env.META_WEBHOOK_VERIFY_TOKEN = 'vt-123';
    const r = (await call(reg.POST, req('/', { body: { licenseKey: KEY, machineId: MID, wabaId: '1111111', phoneNumberId: '2222222' } }))).json;
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1111111', changes: [] }] });
    const good = 'sha256=' + crypto.createHmac('sha256', SECRET).update(body).digest('hex');
    assert.equal((await call(glob.POST, req('/', { raw: body, headers: { 'x-hub-signature-256': good } }))).status, 200);
    const forged = 'sha256=' + 'a'.repeat(64);
    const h = await hook.POST(req('/', { raw: body, headers: { 'x-hub-signature-256': forged } }), { params: { id: r.bindingId } }); assert.equal(h.status, 200);
    const p = await call(pull.POST, req('/', { body: { bindingId: r.bindingId, pullSecret: r.pullSecret } }));
    assert.equal(p.json.count, 2); assert.equal(p.json.events[0].verified, true); assert.equal(p.json.events[1].verified, false);
});

test.after(() => { globalThis.fetch = realFetch; });

test('signup: coexistence (number already on the WhatsApp Business app) never calls /register and hands over no PIN', async () => {
    on(); const { json: { state } } = await begin();
    const f = await finish(state, { coexistence: true }); assert.equal(f.status, 200, f.text);
    assert.ok(graphCalls.find((c) => c.path === '1111111/subscribed_apps'), 'the WABA is still subscribed to the app');
    assert.ok(!graphCalls.some((c) => c.path === '2222222/register'), 'registering a number that is in use in the app would take it away from the app');
    const c = await collect(state); assert.equal(c.json.status, 'ready'); assert.equal(c.json.coexistence, true); assert.equal(c.json.pin, null); assert.equal(c.json.accessToken, TOKEN);
    const s2 = (await begin()).json.state; await finish(s2); const c2 = await collect(s2); assert.equal(c2.json.coexistence, false); assert.match(c2.json.pin, /^\d{6}$/);   // normal signups unchanged
});
