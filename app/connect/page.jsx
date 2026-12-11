import ConnectClient from './ConnectClient';
import { APP_ID, CONFIG_ID, GRAPH_VERSION, signupEnabled, STATE_RE } from '@/lib/waSignup';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Connect WhatsApp · Zyqora', robots: { index: false, follow: false } };

// Public page opened from the Zyqora app. It holds no secrets: only the (public) app id and configuration id, plus the one-time signup reference.
export default function ConnectPage({ searchParams }) {
    const state = typeof searchParams?.state === 'string' && STATE_RE.test(searchParams.state) ? searchParams.state : '';
    return <ConnectClient appId={APP_ID()} configId={CONFIG_ID()} version={GRAPH_VERSION()} state={state} enabled={signupEnabled()} />;
}
