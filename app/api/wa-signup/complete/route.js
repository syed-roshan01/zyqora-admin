import { NextResponse } from 'next/server';
import { kv } from '@vercel/kv';
import { allow, clientIp } from '@/lib/rateLimit';
import { signupEnabled, stateKey, STATE_RE, DIGITS, CODE_RE, READY_TTL, APP_ID, graph, seal, newPin } from '@/lib/waSignup';

export const dynamic = 'force-dynamic';
const fail = (error, status = 400) => NextResponse.json({ ok: false, error }, { status });

// PUBLIC (signup-reference authenticated), called by the /connect page after Meta's popup finishes.
// Exchanges the one-time code for the customer's business token (server-to-server, App Secret stays here), checks that the number belongs to
// that WABA, subscribes the WABA to our app, registers the number, then parks the token ENCRYPTED until the customer's app collects it.
export async function POST(req) {
    if (!signupEnabled()) return new NextResponse('Not activated', { status: 404 });
    const b = await req.json().catch(() => ({}));
    const coexistence = b.coexistence === true;      // the number is already on the WhatsApp Business app: Meta keeps it registered, so we must NOT call /register
    const state = String(b.state || ''); const code = String(b.code || ''); const wabaId = String(b.wabaId || ''); const phoneNumberId = String(b.phoneNumberId || '');
    if (!STATE_RE.test(state) || !CODE_RE.test(code) || !DIGITS.test(wabaId) || !DIGITS.test(phoneNumberId)) return fail('bad_request');
    if (!(await allow(`wasu:cip:${clientIp(req)}`, 30, 3600)) || !(await allow(`wasu:cs:${state}`, 5, 900))) return fail('rate_limited', 429);
    const key = stateKey(state); const rec = await kv.get(key);
    if (!rec) return fail('This signup link has expired. Start again from Zyqora.', 404);
    if (rec.st !== 'pending') return fail('This signup link was already used. Start again from Zyqora.', 409);
    await kv.set(key, { ...rec, st: 'working' }, { ex: READY_TTL });          // single use: a second request now sees "working"
    try {
        const ex = await graph('oauth/access_token', { query: { client_id: APP_ID(), client_secret: process.env.META_APP_SECRET, code } });
        const token = ex && ex.access_token; if (typeof token !== 'string' || token.length < 20) throw new Error('Meta did not return an access token.');
        const nums = await graph(`${wabaId}/phone_numbers`, { token, query: { fields: 'id', limit: 100 } });
        if (!(nums.data || []).some((n) => String(n.id) === phoneNumberId)) throw new Error('That phone number is not on the WhatsApp account that signed up.');
        await graph(`${wabaId}/subscribed_apps`, { method: 'POST', token });
        const pin = coexistence ? null : newPin(); let registerError = null;
        if (!coexistence) {
            try { await graph(`${phoneNumberId}/register`, { method: 'POST', token, body: { messaging_product: 'whatsapp', pin } }); }
            catch (e) { registerError = String(e.message || 'Could not register the number.').slice(0, 200); }
        }
        await kv.set(key, { k: rec.k, m: rec.m, h: rec.h, t: rec.t, st: 'ready', w: wabaId, p: phoneNumberId, enc: seal({ token, pin }, state), re: registerError, co: coexistence ? 1 : 0 }, { ex: READY_TTL });
        return NextResponse.json({ ok: true });
    } catch (e) {
        const msg = String((e && e.message) || 'Signup could not be completed.').slice(0, 200);
        await kv.set(key, { k: rec.k, m: rec.m, h: rec.h, t: rec.t, st: 'failed', err: msg }, { ex: READY_TTL });
        return fail(msg, 502);
    }
}
