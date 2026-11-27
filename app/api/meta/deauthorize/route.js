import { NextResponse } from 'next/server';
import { kv } from '@vercel/kv';
import { metaEnabled, parseSignedRequest, readSignedRequest, userRef, DELETION_TTL_SEC } from '@/lib/metaCallbacks';

export const dynamic = 'force-dynamic';

// Meta "Deauthorize Callback URL": POSTed with signed_request when a user removes the app.
// We only record the event (hashed user ref). Zyqora keeps no Facebook access tokens in this app, so there is nothing to revoke here.
export async function POST(req) {
    if (!metaEnabled()) return new NextResponse('Not activated', { status: 404 });
    const r = await readSignedRequest(req);
    if (r.tooLarge) return new NextResponse('Too large', { status: 413 });
    const p = parseSignedRequest(r.signed);
    if (!p) return new NextResponse('Bad signed_request', { status: 400 });
    try { await kv.set(`meta:deauth:${userRef(p.user_id)}`, { t: Date.now() }, { ex: DELETION_TTL_SEC }); } catch { /* recording is best-effort; still acknowledge */ }
    return NextResponse.json({ ok: true });
}
export async function GET() { return new NextResponse('Method not allowed', { status: 405 }); }
