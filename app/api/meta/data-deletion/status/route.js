import { NextResponse } from 'next/server';
import { kv } from '@vercel/kv';
import { metaEnabled, codeValid, deletionKey } from '@/lib/metaCallbacks';

export const dynamic = 'force-dynamic';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (status, body) => new NextResponse(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Data deletion status</title><body style="font-family:system-ui;max-width:560px;margin:48px auto;padding:0 16px"><h1>Data deletion status</h1>${body}<p>Questions: support@zyqora.in</p></body>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function GET(req) {
    if (!metaEnabled()) return new NextResponse('Not activated', { status: 404 });
    const code = new URL(req.url).searchParams.get('code');
    if (!codeValid(code)) return page(400, '<p>Invalid confirmation code.</p>');
    const rec = await kv.get(deletionKey(code));
    if (!rec) return page(404, '<p>No request found for this confirmation code (it may have expired).</p>');
    return page(200, `<p>Confirmation code: <b>${esc(code)}</b></p><p>Received: ${esc(new Date(rec.t).toUTCString())}</p><p>Status: <b>${esc(rec.status)}</b></p><p>${esc(rec.note)}</p>`);
}
