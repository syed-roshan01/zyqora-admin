# Zyqora Admin Panel — Deploy Guide

## 1. Push to GitHub

Create a new GitHub repo named `zyqora-admin` and push this folder to it.

```bash
git init
git add .
git commit -m "init: zyqora admin panel"
git remote add origin https://github.com/<your-username>/zyqora-admin.git
git push -u origin main
```

---

## 2. Create Vercel Project

1. Go to [vercel.com](https://vercel.com) → **Add New → Project**
2. Import your `zyqora-admin` GitHub repo
3. Framework preset: **Next.js** (auto-detected)
4. Click **Deploy**

---

## 3. Create KV Database

1. In your Vercel project → **Storage** tab
2. Click **Create Database → KV**
3. Name it `zyqora-kv`, select the same region as your project
4. Click **Connect** — this automatically adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` to your project's environment variables

---

## 4. Add Environment Variables

In Vercel → Project → **Settings → Environment Variables**, add:

| Variable | Value |
|---|---|
| `JWT_SECRET` | Run `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` and paste the output |
| `SUPER_ADMIN_USER` | `toros` (or your chosen username) |
| `SUPER_ADMIN_PASS` | A strong password you'll use to log in |
| `LICENSE_SECRET` | `Zyq$7mKp9xLv2WnBd5tYs6hJfQe1cR8uAoVz3TGw` (must match Zyqora app's server.js) |

> `KV_REST_API_URL` and `KV_REST_API_TOKEN` are added automatically in Step 3.

---

## 5. Redeploy

After adding env vars → **Deployments → Redeploy** (or push a new commit).

---

## 6. First Login

Visit `https://your-project.vercel.app` → redirected to `/login`.

Enter the username and password from Step 4.

**On first login**, the super admin account is auto-created in KV from your env vars.

---

## 7. Integrate with Zyqora Desktop App (Online Validation)

In `server.js`, replace the local HMAC check with an online call:

```js
const ADMIN_PANEL_URL = 'https://your-project.vercel.app';

async function validateOnline(key, machineId) {
    try {
        const res = await fetch(`${ADMIN_PANEL_URL}/api/licenses/validate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key, machineId }),
            signal: AbortSignal.timeout(8000), // 8s timeout
        });
        return await res.json();
    } catch {
        return null; // offline — fall back to local HMAC check
    }
}
```

Call this in your `/api/license/activate` and `/api/license/status` handlers. If it returns `null` (offline), fall back to the current local HMAC logic.

---

## Roles

| Role | Can do |
|---|---|
| **super** | Everything: create admins, see all licenses, revoke any license |
| **admin** | Generate keys for their own clients, see only their own licenses, revoke their own keys |
| **whitelabel** | Reseller account created by a super admin: logs into this same panel, generates only the license types (desktop / cloud / app) and up to the total license limit the super admin assigns. Limits and allowed types can be changed any time and apply to the reseller's session live. |

### Whitelabel clients

Manage them under **Whitelabel** (super admin only). Each client stores name, phone, email, business details and notes, gets their own username/password for this panel, and can be limited per license type and total number of licenses. Deactivate a client to instantly block generation with their existing session. Licenses they issue are marked and excluded from your direct Sales/Stats revenue; view them via the Whitelabel table or the Licenses page.

---

## Validate Endpoint (called by Zyqora app)

```
POST /api/licenses/validate
Body: { "key": "ZYQ-...", "machineId": "XXXX-XXXX-..." }

Response (valid):
{
  "valid": true,
  "plan": "monthly",
  "deviceLimit": 1,
  "isLifetime": false,
  "daysLeft": 28,
  "secondsLeft": 2419200,
  "expiry": "2025-08-01T00:00:00.000Z"
}

Response (invalid):
{ "valid": false, "error": "Key has been revoked" }
```

## Meta callbacks (Tech Provider)
Endpoints (disabled/404 until `META_APP_SECRET` is set in Vercel env; server-side only):
- `POST /api/meta/deauthorize`, `POST /api/meta/data-deletion`, `GET /api/meta/data-deletion/status?code=…`
- Optional `META_PUBLIC_BASE_URL` (default `https://zyqora.in`) is the host used in the status `url` returned to Meta.
- These live in this (admin) project. To serve them at `https://zyqora.in/api/meta/*`, add to the **zyqora.in** project's `vercel.json`
  (replace the host with this project's real production domain):
  `{ "rewrites": [{ "source": "/api/meta/:path*", "destination": "https://admin.zyqora.in/api/meta/:path*" }] }`
  Verify with: `curl -i -X POST https://zyqora.in/api/meta/data-deletion -d signed_request=x` → expect 400 (not 404/405/HTML) once enabled.

## Connect with Facebook (Meta Embedded Signup)
- New secret env var **`WA_SIGNUP_KEY`**: at least 32 random characters. Seals the customer business token while it waits (max 10 minutes) for the customer's app to collect it. Without it (or without `META_APP_SECRET`) the `/api/wa-signup/*` endpoints return 404 and `/connect` shows "not available".
- Optional: `META_APP_ID` (default Zyqora's app), `META_ES_CONFIG_ID` (Facebook Login for Business configuration id), `META_GRAPH_VERSION`.
- Page: `https://admin.zyqora.in/connect?state=…` (opened by the Zyqora app). Meta settings needed: Facebook Login for Business → "Login with the JavaScript SDK" = Yes, Allowed Domains includes `https://admin.zyqora.in/`.
- Data handling: Vercel KV briefly holds a signup record (`wasu:<state>`, 15 min) and, after Meta returns, the customer token AES-256-GCM encrypted (≤10 min, deleted on hand-over). Relay queue items from `/api/wa-relay/global` carry `v:1` so apps trust only server-verified events for Facebook-connected accounts.

## Coexistence

The /connect page offers "I already use this number in the WhatsApp Business app". That path launches Embedded Signup with featureType whatsapp_business_app_onboarding, skips /register in /api/wa-signup/complete and returns no PIN from /claim. Subscribe the Meta app webhook to history, smb_app_state_sync, smb_message_echoes and account_update. History arrives through the relay queue (cap 200 items), so large imports are best-effort; raise QUEUE_CAP in the relay if needed.
