# Native AI page (owner-funded, no renter login)

This runbook covers the **DisFAP-native AI page**: a small chat application served
by DisFAP itself and opened inside the renter's isolated Linux session. The
owner stores a paid provider **API key** server-side; the renter never sees the
key and never signs in to OpenAI, Google, or Anthropic.

It is the no-extra-login alternative to the owner-hosted LibreChat path in
[`owner-api-app-librechat.md`](owner-api-app-librechat.md). Use this path when
the owner wants the simplest possible renter experience and accepts that DisFAP
proxies the model request.

> **Not supported:** sharing a consumer subscription (ChatGPT Plus, Gemini
> Advanced, Claude Pro). Those plans have no API key and no legitimate way to
> hand a session to another person. Uploading an account password, cookie, or
> logged-in browser profile is prohibited and does not work here. Only paid API
> keys are accepted.

## What the renter sees

1. The renter rents an `ai-native` listing at the owner's hourly rate.
2. DisFAP boots the Linux workspace and hands the guest browser a URL like
   `https://app.example.com/ai.html#t=<session-token>`.
3. Firefox opens the page inside the session. The page reads the token from the
   URL **fragment** (never sent to the web server), removes it from the address
   bar, and posts chat requests to `/api/ai/chat`.
4. The API decrypts the owner's key, calls the provider, and returns only the
   assistant text. The key never reaches the browser.

The token is bound to that one session and stops working when the session ends
or its rental is released. There is no separate AI login.

## Prerequisites

| Requirement | Notes |
|---|---|
| Paid provider API key | OpenAI (`sk-…`), Anthropic (`sk-ant-…`), or a Google AI Studio Gemini key |
| Public HTTPS origin for DisFAP | `DFAP_PUBLIC_BASE_URL`, reachable from the session VM |
| Egress: session → DisFAP origin | The VM only needs to load the AI page; provider calls are made by the API |
| Egress: API → provider | The control-plane host needs outbound HTTPS to the provider API |
| `DFAP_DEV_FALLBACK=false` + Postgres | Real keys and sessions require the database |

### Environment

```bash
# Public origin the guest browser opens. No trailing slash.
DFAP_PUBLIC_BASE_URL=https://app.example.com

# Optional: capability lifetime, 60..86400 seconds (default 86400 = 24 h).
DFAP_AI_TOKEN_TTL_S=86400
```

`DFAP_PUBLIC_BASE_URL` is **not** used for provider calls. It only builds the
page URL. If the deployment sits behind a CDN or load balancer, the VM must be
able to reach that origin on 443.

### Egress allowlist

The existing session egress allowlist is CIDR-based. For native AI:

- Allow the DisFAP origin's `/32` (or the CDN/ALB CIDRs that front it) on 443.
- The session VM does **not** need `api.openai.com`, `api.anthropic.com`, or
  `generativelanguage.googleapis.com`. Those connections come from the API
  host, whose egress is managed separately.

## Owner setup

### 1. Store a provider key

Keys are accepted only from the authenticated owner. The API seals the key with
the credential-key provider before writing it to `ai_provider_keys`; the
plaintext is never stored, logged, or returned.

From the owner UI, use **List software → Provider API keys** and paste the key.
Equivalent HTTP calls (replace the bearer token with the owner's OIDC access
token):

```bash
curl -X PUT https://app.example.com/api/ai/keys/chatgpt \
  -H "Authorization: Bearer $OWNER_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"apiKey":"sk-..."}'

curl https://app.example.com/api/ai/keys \
  -H "Authorization: Bearer $OWNER_TOKEN"
# {"keys":[{"provider":"chatgpt","keyFingerprint":"<sealing-key-id>","updatedAt":"..."}]}

curl -X DELETE https://app.example.com/api/ai/keys/chatgpt \
  -H "Authorization: Bearer $OWNER_TOKEN"
```

Provider identifiers are `chatgpt` (OpenAI), `gemini` (Google), and `claude`
(Anthropic). A key is per owner and per provider; every `ai-native` listing that
owner publishes for that provider uses the same key.

Published OpenAI agents use OpenAI API keys directly. The local marketplace's
private ChatGPT session tokens cannot authorize renter access.

The upload does **not** make a test call. A wrong or revoked key is detected on
the first chat request and surfaces as `502 ai_provider_unavailable`; the
upstream status is logged without the key. Rotate by sending `PUT` again — the
new sealed value replaces the old one immediately.

### 2. Publish a native listing

In **List software**, choose **DisFAP-hosted AI (owner-funded)**, select the
provider, and optionally pin a model. Leave the URL and account fields empty —
native listings do not accept either.

The API rejects the listing with `400` if the owner has no stored key for that
provider, so configure the key first.

Request shape (for scripted setup):

```bash
curl -X POST https://app.example.com/api/marketplace/licenses \
  -H "Authorization: Bearer $OWNER_TOKEN" \
  -H 'content-type: application/json' \
  -d '{
    "softwareName": "Owner-funded AI",
    "version": "2026.12",
    "category": "productivity",
    "description": "AI chat funded by the owner. No provider account needed.",
    "os": "linux",
    "applicationProfile": "web-browser",
    "native": true,
    "aiProvider": "chatgpt",
    "hourlyRateUsd": 2.5,
    "maxDurationHours": 4
  }'
```

`aiModel` is optional. Defaults when absent:

| Provider | Default model |
|---|---|
| `chatgpt` | `gpt-4o-mini` |
| `gemini` | `gemini-2.5-flash` |
| `claude` | `claude-sonnet-4-5` |

The owner form leaves model selection to DisFAP. If the default model is
unavailable, the service checks the same provider for a compatible alternative.
Provider rates can vary by model. Existing API listings with an explicit model
continue to use it.

### 3. Price the listing

The renter pays the hourly workspace rate through DisFAP. The provider bills the
owner's API account separately. DisFAP does not mark up or meter model tokens in
this version, so set the hourly rate with worst-case usage in mind.

Built-in limits per request:

- 50 messages, 20,000 characters per message, 100,000 characters total.
- 1,024 output tokens (server-side cap; not configurable per listing yet).
- 30 requests per rolling minute per session token.
- One non-streaming completion call; the reply arrives as a single JSON body.

These caps bound accidental runaway cost but are not a spending guarantee. Use
the provider's own project/workspace budgets and key restrictions as the hard
stop.

## Renter flow

1. Rent the listing from the catalog. The card is labelled with the provider and
   **Owner-funded AI**.
2. Wait for the workspace to become ready and connect as usual.
3. The isolated Firefox opens the DisFAP AI page. Ask a question; the answer is
   produced with the owner's key.
4. Ending the session (or the rental window expiring) invalidates the capability.
   Reconnecting inside the disconnect grace window keeps working.

No provider login, cookie, or subscription is involved. The renter cannot see
the owner's key, and the page never sends the session token to the web server as
part of a URL (only in the `Authorization` header to `/api/ai/chat`).

## Security model

- **At rest:** keys are sealed with the credential-key provider in
  `ai_provider_keys.encrypted_key`; only the sealing-key id is stored beside it.
  Database access alone does not reveal a usable provider key.
- **In transit:** all traffic is HTTPS. The browser talks to DisFAP; DisFAP talks
  to the provider.
- **In the session:** the page holds a random 32-byte token in memory. The
  database stores only `SHA-256(token)` in `sessions.ai_token_hash`, with
  `sessions.ai_token_expires_at`. The URL fragment is stripped from the address
  bar on load and is not included in referrers.
- **Authorization:** `/api/ai/chat` accepts the token only while the session is
  live and the listing is `rented` to that session's user. A terminal or
  terminating session fails closed.
- **Blast radius:** a leaked token is a session-scoped chat capability, not a
  provider key. It dies with the session and is rate-limited.
- **Headers:** errors never include the key, the upstream response body, or the
  database row. Provider failures are a generic `502`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Page says “No session token was found” | opened `/ai.html` directly, or the fragment was stripped | open it from a rented session (the launch URL carries `#t=…`) |
| `401` / “session has ended” | session ended, terminating, or capability expired | start a new session; check `DFAP_AI_TOKEN_TTL_S` |
| `403` / listing not active | rental released or moved to another renter | end and re-rent |
| `503` “owner has not configured…” | no key for the listing's provider | owner stores the key, then re-rents |
| `503` “API key could not be opened” | credential-key rotation removed the sealing key | restore the retired key or store the provider key again |
| `502 ai_provider_unavailable` | bad/revoked key, provider outage, quota, or timeout | check API logs for `provider` + `upstreamStatus`; rotate the key |
| Page loads but cannot reach the API | VM egress blocks the DisFAP origin, or `DFAP_PUBLIC_BASE_URL` is wrong | allow the origin CIDR on 443 and set the env var to the public origin |

Log lines for a provider failure contain `provider` and `upstreamStatus` only —
never the key, prompt, or response body.

## Key rotation and teardown

```bash
# Rotate: replace the sealed value.
curl -X PUT https://app.example.com/api/ai/keys/claude \
  -H "Authorization: Bearer $OWNER_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"apiKey":"sk-ant-..."}'

# Revoke: future chats fail 503 until a key is stored again.
curl -X DELETE https://app.example.com/api/ai/keys/claude \
  -H "Authorization: Bearer $OWNER_TOKEN"
```

To retire a listing: pause or delete it using the normal marketplace controls.
Existing sessions keep their already-minted token until they end; deleting the
key immediately breaks their next chat. To stop everything now, end the active
sessions and delete the key.

## Current limitations

- Non-streaming responses; no token-by-token rendering.
- Text only: no image/file attachments, tools, function calling, or system-prompt
  editor in the page.
- One conversation per page load; history is kept in the browser tab only, not
  on the server.
- One key per owner per provider; per-listing budgets and usage metering are not
  implemented yet. Use provider-side project limits.
- `ai-native` listings are Linux-only because they open a browser profile.
- The AI page must be reachable from the VM. A DisFAP deployment that is only
  reachable on a private network will need an egress route or a public origin.
