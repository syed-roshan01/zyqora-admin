'use client';
import { useEffect, useRef, useState } from 'react';

const BOX = { maxWidth: 480, margin: '10vh auto', padding: 28, fontFamily: 'system-ui, Segoe UI, Roboto, Arial, sans-serif', border: '1px solid #e2e8f0', borderRadius: 16, background: '#fff', color: '#0f172a' };
const BTN = { display: 'inline-block', padding: '12px 20px', borderRadius: 10, border: 0, background: '#1877f2', color: '#fff', fontSize: 16, fontWeight: 600, cursor: 'pointer' };

export default function ConnectClient({ appId, configId, version, state, enabled }) {
    const [phase, setPhase] = useState('idle');           // idle | working | done | error
    const [msg, setMsg] = useState('');
    const [sdk, setSdk] = useState(false);
    const [onApp, setOnApp] = useState(false);          // the number is already used in the WhatsApp Business app (coexistence)
    const coex = useRef(false);
    const got = useRef({ code: null, ids: null, sent: false });

    const send = async () => {
        const g = got.current; if (g.sent || !g.code || !g.ids) return; g.sent = true; setPhase('working'); setMsg('Finishing the connection…');
        try {
            const r = await fetch('/api/wa-signup/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state, code: g.code, wabaId: g.ids.wabaId, phoneNumberId: g.ids.phoneNumberId, coexistence: coex.current }) });
            const j = await r.json().catch(() => ({}));
            if (r.ok && j.ok) { setPhase('done'); setMsg('Connected. You can close this tab and go back to Zyqora.'); }
            else { setPhase('error'); setMsg(j.error || 'Could not finish the connection. Go back to Zyqora and start again.'); }
        } catch { setPhase('error'); setMsg('Could not reach Zyqora. Check your internet connection and try again from the app.'); }
    };

    useEffect(() => {
        const onMsg = (event) => {
            if (!/^https:\/\/(www|web|business)\.facebook\.com$/.test(event.origin)) return;     // only Meta's popup may talk to us
            let d; try { d = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; } catch { return; }
            if (!d || d.type !== 'WA_EMBEDDED_SIGNUP') return;
            if (String(d.event || '').startsWith('FINISH') && d.data && d.data.waba_id && d.data.phone_number_id) { got.current.ids = { wabaId: String(d.data.waba_id), phoneNumberId: String(d.data.phone_number_id) }; send(); }
            else if (String(d.event || '').startsWith('FINISH')) { setPhase('error'); setMsg('No phone number was added to the account. Start again and add a number.'); }
            else if (d.event === 'CANCEL') { setPhase('error'); setMsg('The signup was cancelled before it finished. You can start again.'); }
        };
        window.addEventListener('message', onMsg);
        window.fbAsyncInit = () => { window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version }); setSdk(true); };
        if (!document.getElementById('facebook-jssdk')) { const s = document.createElement('script'); s.id = 'facebook-jssdk'; s.async = true; s.defer = true; s.crossOrigin = 'anonymous'; s.src = 'https://connect.facebook.net/en_US/sdk.js'; document.body.appendChild(s); }
        else if (window.FB) setSdk(true);
        return () => window.removeEventListener('message', onMsg);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const start = () => {
        got.current = { code: null, ids: null, sent: false }; coex.current = onApp; setPhase('working'); setMsg('Waiting for the Meta window…');
        window.FB.login((resp) => {
            if (resp && resp.authResponse && resp.authResponse.code) { got.current.code = resp.authResponse.code; send(); }
            else { setPhase('error'); setMsg('The signup was not completed. You can try again.'); }
        }, { config_id: configId, response_type: 'code', override_default_response_type: true, extras: onApp ? { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' } : { setup: {}, sessionInfoVersion: '3' } });
    };

    if (!enabled) return <main style={BOX}><h1 style={{ fontSize: 22 }}>Not available yet</h1><p>Connecting with Facebook is not switched on for this service yet.</p></main>;
    if (!state) return <main style={BOX}><h1 style={{ fontSize: 22 }}>Open this page from Zyqora</h1><p>This link is missing its signup reference. In Zyqora, go to Official API and choose <b>Connect with Facebook</b>.</p></main>;
    return (
        <main style={BOX}>
            <h1 style={{ fontSize: 22, margin: '0 0 8px' }}>Connect your WhatsApp account</h1>
            <p style={{ color: '#475569', lineHeight: 1.5 }}>Sign in with Facebook, choose your business and WhatsApp number, and Zyqora connects it for you. Zyqora never sees your Facebook password.</p>
            {(phase === 'idle' || phase === 'error') && (
                <fieldset style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 14px', margin: '0 0 16px' }}>
                    <legend style={{ fontSize: 13, color: '#475569', padding: '0 6px' }}>Which number are you connecting?</legend>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '6px 0', cursor: 'pointer' }}><input type="radio" name="kind" checked={!onApp} onChange={() => setOnApp(false)} /><span>A number that is <b>not</b> on WhatsApp yet, or a new number</span></label>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '6px 0', cursor: 'pointer' }}><input type="radio" name="kind" checked={onApp} onChange={() => setOnApp(true)} /><span>A number I already use in the <b>WhatsApp Business app</b> (keep using the app too)</span></label>
                </fieldset>)}
            {(phase === 'idle' || phase === 'error') && <button style={{ ...BTN, opacity: sdk ? 1 : .6 }} disabled={!sdk} onClick={start}>{phase === 'error' ? 'Try again' : 'Continue with Facebook'}</button>}
            {phase === 'working' && <p role="status">{msg}</p>}
            {phase === 'done' && <p role="status" style={{ color: '#15803d', fontWeight: 600 }}>{msg}</p>}
            {phase === 'error' && <p role="alert" style={{ color: '#b91c1c' }}>{msg}</p>}
            <p style={{ color: '#64748b', fontSize: 13, marginTop: 20 }}>After connecting, add a payment method in WhatsApp Manager so you can send messages.</p>
        </main>
    );
}
