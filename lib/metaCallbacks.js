import crypto from 'crypto';

// Meta Facebook Login app callbacks (Deauthorize + Data Deletion Request).
// META_APP_SECRET is read server-side only; never sent to a browser. Endpoints return 404 until it is set.
// Format per Meta docs: signed_request = base64url(signature) + '.' + base64url(payload); signature = HMAC-SHA256(encodedPayload, appSecret).

export const metaEnabled = () => !!process.env.META_APP_SECRET;
export const publicBase = () => (process.env.META_PUBLIC_BASE_URL || 'https://zyqora.in').replace(/\/+$/, '');
export const MAX_REQ_BYTES = 8 * 1024;
export const DELETION_TTL_SEC = 365 * 86400;
const B64U = /^[A-Za-z0-9_-]+$/;

/** Returns the decoded payload object, or null if malformed / bad signature / wrong algorithm. */
export function parseSignedRequest(signed, appSecret = process.env.META_APP_SECRET) {
    if (!appSecret || typeof signed !== 'string' || signed.length > MAX_REQ_BYTES) return null;
    const parts = signed.split('.');
    if (parts.length !== 2 || !B64U.test(parts[0]) || !B64U.test(parts[1])) return null;
    const sig = Buffer.from(parts[0], 'base64url');
    const want = crypto.createHmac('sha256', appSecret).update(parts[1]).digest();
    if (sig.length !== want.length || !crypto.timingSafeEqual(sig, want)) return null;
    let payload; try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return null; }
    if (!payload || typeof payload !== 'object' || String(payload.algorithm).toUpperCase() !== 'HMAC-SHA256') return null;
    if (typeof payload.user_id !== 'string' && typeof payload.user_id !== 'number') return null;
    return { ...payload, user_id: String(payload.user_id) };
}

/** Extract signed_request from a form-encoded or JSON POST body. Bounded size. */
export async function readSignedRequest(req) {
    const text = await req.text();
    if (Buffer.byteLength(text) > MAX_REQ_BYTES) return { tooLarge: true };
    let sr = null;
    if ((req.headers.get('content-type') || '').includes('json')) { try { sr = JSON.parse(text).signed_request; } catch { /* ignore */ } }
    else sr = new URLSearchParams(text).get('signed_request');
    return { signed: typeof sr === 'string' ? sr : null };
}

/** One-way reference so we never store the raw app-scoped user id in the status record. */
export const userRef = (uid) => crypto.createHmac('sha256', process.env.META_APP_SECRET || '').update(`asid:${uid}`).digest('hex').slice(0, 32);
export const newConfirmationCode = () => crypto.randomBytes(12).toString('hex');
export const codeValid = (c) => typeof c === 'string' && /^[a-f0-9]{24}$/.test(c);
export const deletionKey = (c) => `meta:del:${c}`;
export const statusUrl = (code) => `${publicBase()}/api/meta/data-deletion/status?code=${code}`;
