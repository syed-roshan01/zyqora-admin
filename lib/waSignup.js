import crypto from 'crypto';

// Embedded Signup (Tech Provider). The customer signs up on /connect (Meta's popup), this server exchanges Meta's one-time code for the
// customer's business token, subscribes their WABA, registers the number, and hands the token to the customer's Zyqora app ONCE.
// The token is kept encrypted for at most READY_TTL seconds and is deleted the moment the app collects it. It is never logged.

export const APP_ID = () => process.env.META_APP_ID || '1632036307786250';
export const CONFIG_ID = () => process.env.META_ES_CONFIG_ID || '1474684708186597';
export const GRAPH_VERSION = () => process.env.META_GRAPH_VERSION || 'v26.0';
const signupKey = () => process.env.WA_SIGNUP_KEY || '';
/** Off until the App Secret AND a signup encryption key (>= 32 chars) are configured. */
export const signupEnabled = () => !!process.env.META_APP_SECRET && signupKey().length >= 32;

export const STATE_TTL = 15 * 60;       // customer has 15 minutes to finish Meta's popup
export const READY_TTL = 10 * 60;       // a finished signup waits at most 10 minutes for the app to collect it
export const stateKey = (s) => `wasu:${s}`;
export const STATE_RE = /^[A-Za-z0-9_-]{32}$/;
export const DIGITS = /^\d{5,25}$/;
export const CODE_RE = /^[A-Za-z0-9_.~-]{10,1000}$/;
export const sha256hex = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const newState = () => crypto.randomBytes(24).toString('base64url');
export const newPin = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

const key32 = () => crypto.createHash('sha256').update('wasu-key:' + signupKey()).digest();
/** AES-256-GCM, bound to the signup reference so a record cannot be replayed under another one. */
export function seal(obj, aad) {
    const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key32(), iv); c.setAAD(Buffer.from(String(aad)));
    const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), ct].map((b) => b.toString('base64url')).join('.');
}
export function open(sealed, aad) {
    const [iv, tag, ct] = String(sealed).split('.').map((x) => Buffer.from(x, 'base64url'));
    const d = crypto.createDecipheriv('aes-256-gcm', key32(), iv); d.setAAD(Buffer.from(String(aad))); d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(ct), d.final()]).toString('utf8'));
}

/** Minimal Graph call. Errors carry Meta's message (never a token) so the customer sees what went wrong. */
export async function graph(path, { method = 'GET', token, query, body } = {}) {
    const u = new URL(`https://graph.facebook.com/${GRAPH_VERSION()}/${path}`);
    for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, String(v));
    const headers = {}; if (token) headers.Authorization = `Bearer ${token}`; if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(u, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000), cache: 'no-store' });
    let j = null; try { j = await res.json(); } catch { /* non-JSON */ }
    if (!res.ok || (j && j.error)) {
        const e = new Error(j && j.error && j.error.message ? String(j.error.message).slice(0, 200) : `Meta returned ${res.status}`);
        e.code = (j && j.error && j.error.code) || 0; e.status = res.status; throw e;
    }
    return j || {};
}
