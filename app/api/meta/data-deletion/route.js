import { NextResponse } from 'next/server';
import { kv } from '@vercel/kv';
import { metaEnabled, parseSignedRequest, readSignedRequest, userRef, newConfirmationCode, deletionKey, statusUrl, DELETION_TTL_SEC } from '@/lib/metaCallbacks';

export const dynamic = 'force-dynamic';

// Meta "Data Deletion Request URL". Must answer JSON { url, confirmation_code }.
// This app stores no data keyed by Facebook app-scoped user id, so the request is recorded and marked completed with that explanation.
export async function POST(req) {
    if (!metaEnabled()) return new NextResponse('Not activated', { status: 404 });
    const r = await readSignedRequest(req);
    if (r.tooLarge) return new NextResponse('Too large', { status: 413 });
    const p = parseSignedRequest(r.signed);
    if (!p) return new NextResponse('Bad signed_request', { status: 400 });
    const code = newConfirmationCode();
    await kv.set(deletionKey(code), { t: Date.now(), ref: userRef(p.user_id), status: 'completed',
        note: 'Zyqora does not store personal data keyed to your Facebook app-scoped ID, so there was nothing to delete under this identifier.' }, { ex: DELETION_TTL_SEC });
    return NextResponse.json({ url: statusUrl(code), confirmation_code: code });
}
export async function GET() { return new NextResponse('Method not allowed', { status: 405 }); }
