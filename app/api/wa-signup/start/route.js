import { NextResponse } from 'next/server';
import { kv } from '@vercel/kv';
import { authCustomerLicense } from '@/lib/waOnboarding';
import { allow, clientIp } from '@/lib/rateLimit';
import { publicBase } from '@/lib/waRelay';
import { signupEnabled, newState, stateKey, STATE_TTL } from '@/lib/waSignup';

export const dynamic = 'force-dynamic';

// PUBLIC (license-authenticated): begins a "Connect with Facebook" signup. Returns the page the customer opens in their browser.
// The app sends only a HASH of a secret it keeps; only the app that knows the secret can later collect the result.
export async function POST(req) {
    if (!signupEnabled()) return new NextResponse('Not activated', { status: 404 });
    const b = await req.json().catch(() => ({}));
    const a = await authCustomerLicense(b.licenseKey, b.machineId);
    if (!a.ok) return NextResponse.json({ ok: false, error: a.error }, { status: a.status });
    if (a.license.features && a.license.features.officialApi === false) return NextResponse.json({ ok: false, error: 'Official API is not included in this plan.' }, { status: 403 });
    if (!/^[a-f0-9]{64}$/.test(String(b.claimHash || ''))) return NextResponse.json({ ok: false, error: 'bad_request' }, { status: 400 });
    if (!(await allow(`wasu:start:${a.key}`, 10, 3600)) || !(await allow(`wasu:startip:${clientIp(req)}`, 30, 3600))) return NextResponse.json({ ok: false, error: 'rate_limited' }, { status: 429 });
    const state = newState();
    await kv.set(stateKey(state), { k: a.key, m: a.machineId, h: b.claimHash, st: 'pending', t: Date.now() }, { ex: STATE_TTL });
    return NextResponse.json({ ok: true, state, url: `${publicBase(req)}/connect?state=${encodeURIComponent(state)}`, expiresInSec: STATE_TTL });
}
