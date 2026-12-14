# Runbook — owner-funded API app via LibreChat

**Goal.** An owner funds AI usage with their **own API keys**, and a DisFAP
renter uses a chat app through the pixel-only session. The renter needs no
provider account and never sees the API keys. The provider sees API calls from
the owner's app, which is exactly the supported model.

This is the **owner-hosted custom app** path (listing kind `custom-ai-app`). It
does **not** collect, store, or replay an owner's or renter's consumer login,
password, MFA code, or browser session. A consumer subscription (ChatGPT Plus,
Gemini Advanced, Claude Pro) cannot be used here — those accounts have no API.

> **Honest limitation.** LibreChat requires its own login. The renter signs into
> a LibreChat account the owner created for them (or an SSO configuration the
> owner provides). For an owner-funded chat experience without a separate app
> login, use the implemented [DisFAP-native AI page](native-ai-page.md).

---

## 1. Get the owner's API keys

| Provider | Where | Billing |
|---|---|---|
| OpenAI | `https://platform.openai.com/api-keys` | Prepaid credits |
| Google Gemini | `https://aistudio.google.com/apikey` | Free tier + paid via Cloud billing (EEA/UK/CH require paid) |
| Anthropic | `https://console.anthropic.com/settings/keys` | Prepaid credits |

Use a **dedicated project/key per study** with a spend cap. Do not reuse a
personal key you use elsewhere.

---

## 2. Deploy LibreChat

The reference stack is in [`deploy/librechat/`](../../deploy/librechat/):

```sh
cd deploy/librechat
cp .env.example .env

# Generate the four LibreChat crypto values and paste them into .env:
openssl rand -hex 32   # CREDS_KEY
openssl rand -hex 16   # CREDS_IV
openssl rand -hex 32   # JWT_SECRET
openssl rand -hex 32   # JWT_REFRESH_SECRET
openssl rand -hex 16   # MEILI_MASTER_KEY
```

Fill in `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, and `GOOGLE_KEY`, then:

```sh
docker compose up -d
docker compose logs -f api
```

For a real deployment:

1. Point DNS at the host.
2. Set `LIBRECHAT_DOMAIN=<fqdn>` and `CADDY_ACME_EMAIL=<you>` in `.env`, and
   update `DOMAIN_CLIENT` / `DOMAIN_SERVER` to `https://<fqdn>`.
3. Leave `tls internal` commented in `Caddyfile` (Caddy obtains Let's Encrypt).

For local evaluation only, set `LIBRECHAT_DOMAIN=localhost` and uncomment
`tls internal` in `Caddyfile`.

---

## 3. Create accounts

LibreChat's first registered user becomes admin. Create it yourself, then one
account per renter:

```sh
docker compose exec api npm run create-user
```

Keep `ALLOW_REGISTRATION=false` so nobody can self-register. There is no
official "no login" mode; do not try to share one login across renters.

---

## 4. List the app in DisFAP

**UI:** *List an app* tab → Application profile **Web browser (owner-hosted AI
app)** → AI access type **Owner-hosted custom AI app** → enter
`https://<fqdn>/` → Publish.

**API:**

```http
POST /api/marketplace/licenses
Content-Type: application/json

{
  "softwareName": "AI research chat (OpenAI + Gemini + Claude)",
  "category": "productivity",
  "os": "linux",
  "applicationProfile": "web-browser",
  "applicationUrl": "https://chat.example.com/",
  "hourlyRateUsd": 2.5,
  "maxDurationHours": 4
}
```

Rules the API enforces:

- `web-browser` listings must be `os: "linux"`.
- A `web-browser` listing **must not** include `credentials` (400).
- `applicationUrl` must be HTTPS, ≤ 2048 chars, with no userinfo.

The URL is stored as listing metadata, separate from the encrypted guest-login
payload. It is delivered to the guest at boot, not to the renter's browser.

---

## 5. Let the session VM reach the app

The session fleet is **default-deny egress**. Two things must be true:

1. The private subnet has a route out (`enable_nat_instance = true` plus a
   `nat_instance_ami_id` in `infra/terraform/modules/session-fleet/`).
2. The app host is allowlisted. The Terraform interface takes **CIDRs, not
   hostnames**:

```hcl
session_egress_allowlist = [
  {
    description = "LibreChat API (study A)"
    cidr        = "203.0.113.10/32"   # the LibreChat host's public IP
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
  }
]
```

`0.0.0.0/0` is rejected by the module's validation. If the app host cannot be
pinned to a stable CIDR, add a domain-aware egress gateway first; do not open
the world.

This is deployment work and is **not** performed by this repo's tests.

---

## 6. Renter flow

1. Renter rents the listing for a bounded duration.
2. DisFAP claims a VM; the guest package carries the profile id + app URL.
3. `dfap-provision.sh` writes `~/.config/dfap/application-url` and an autostart
   entry that runs `dfap-open-app`.
4. Firefox starts with a **fresh profile** and opens the app URL.
5. The renter signs into **their LibreChat account** and chats. The owner's
   provider keys are used server-side by LibreChat and never leave it.
6. On end/expiry, the VM and its Firefox profile are destroyed.

---

## 7. Billing and key hygiene

- The provider bills the **owner's API project**. DisFAP meters only the
  workspace rental; it does not see prompts, outputs, or token usage.
- Set a provider spend cap per study.
- Keep keys only in `deploy/librechat/.env` (bind-mounted, `0600`) or a secret
  manager. Never put them in the listing, URL, Terraform vars, or VM user-data.
- Rotate keys and revoke the old ones at study end.

---

## 8. Teardown

1. Delete the DisFAP listing (or let it expire).
2. `docker compose down` on the LibreChat host.
3. Revoke the provider API keys.
4. Remove renter accounts and any study data on the LibreChat host.

---

## What this runbook does not claim

- Zero-login for the renter (LibreChat needs an account).
- Provider-side seat provisioning or revocation (no provider management API).
- Token/model usage metering in DisFAP.
- Domain-aware egress (Terraform is CIDR-only today).
- Production validation on a live AWS image; that remains a deployment step.
