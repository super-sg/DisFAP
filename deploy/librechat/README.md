# Reference LibreChat stack (owner-hosted API app)

A standalone, owner-run chat app that calls **OpenAI, Gemini, and Anthropic with
the owner's API keys**. It is what a DisFAP owner lists as a `custom-ai-app`
listing; the renter uses it through the pixel-only session and never sees a key.

This directory is **not** part of the DisFAP control plane. Run it on its own
host with a public HTTPS address.

## Quick start

```sh
cd deploy/librechat
cp .env.example .env

# Generate the required secrets and paste them into .env:
openssl rand -hex 32   # CREDS_KEY
openssl rand -hex 16   # CREDS_IV
openssl rand -hex 32   # JWT_SECRET
openssl rand -hex 32   # JWT_REFRESH_SECRET
openssl rand -hex 16   # MEILI_MASTER_KEY

# Add the owner's provider keys, then:
docker compose up -d
docker compose exec api npm run create-user   # create the admin / each renter
```

Open the URL. For local testing set `LIBRECHAT_DOMAIN=localhost` and uncomment
`tls internal` in `Caddyfile`; for production set a real FQDN and leave it
commented (Caddy gets a Let's Encrypt certificate).

Full DisFAP wiring (listing, egress allowlist, renter accounts, teardown):
[`docs/runbooks/owner-api-app-librechat.md`](../../docs/runbooks/owner-api-app-librechat.md).

## Notes

- **Keys stay here.** Never put a provider key in the DisFAP listing, the URL,
  the VM user-data, or the renter session.
- **Login is required.** LibreChat has no official no-login mode. Create one
  account per renter (or configure SSO). For an owner-funded chat experience
  without a separate app login, use the [DisFAP-native AI page](../../docs/runbooks/native-ai-page.md).
- **Pin the image.** `:latest` is for evaluation; pin a digest for production.
