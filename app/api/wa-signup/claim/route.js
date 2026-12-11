import { NextResponse } from 'next/server';
import { kv } from '@vercel/kv';
import crypto from 'crypto';
import { authCustomerLicense } from '@/lib/waOnboarding';
import { allow } from '@/lib/rateLimit';
import { signupEnabled, stateKey, STATE_RE, sha256hex, open } from '@/lib/waSignup';

export const dynamic = 'force-dynamic';
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// PUBLIC (license + claim-secret authenticated): the customer's Zyqora app collects the finished signup. The token is returned ONCE and deleted.
export async function POST(req) {
    if (!signupEnabled()) return new NextResponse('Not activated', { status: 404 });
    const b = await req.json().catch(() => ({}));
    const a = await authCustomerLicense(b.licenseKey, b.machineId);
    if (!a.ok) return NextResponse.json({ ok: false, error: a.error }, { status: a.status });
    const state = String(b.state || ''); if (!STATE_RE.test(state) || typeof b.claimSecret !== 'string' || b.claimSecret.length < 32 || b.claimSecret.length > 200) return NextResponse.json({ ok: false, error: 'bad_request' }, { status: 400 });
    if (!(await allow(`wasu:claim:${a.key}`, 500, 900))) return NextResponse.json({ ok: false, error: 'rate_limited' }, { status: 429 });
    const key = stateKey(state); const rec = await kv.get(key);
    if (!rec || rec.k !== a.key || rec.m !== a.machineId || !safeEq(rec.h, sha256hex(b.claimSecret))) return NextResponse.json({ ok: false, error: 'expired' }, { status: 404 });
    if (rec.st === 'pending' || rec.st === 'working') return NextResponse.json({ ok: true, status: 'pending' });
    if (rec.st === 'failed') { await kv.del(key); return NextResponse.json({ ok: true, status: 'failed', error: rec.err || 'Signup failed.' }); }
    let sec; try { sec = open(rec.enc, state); } catch { await kv.del(key); return NextResponse.json({ ok: true, status: 'failed', error: 'Signup data could not be read. Start again.' }); }
    await kv.del(key);                                              // one-time hand-over: the server keeps nothing afterwards
    return NextResponse.json({ ok: true, status: 'ready', accessToken: sec.token, pin: sec.pin || null, wabaId: rec.w, phoneNumberId: rec.p, registerError: rec.re || null, coexistence: rec.co === 1 });
}
