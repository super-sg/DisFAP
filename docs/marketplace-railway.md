# Standalone marketplace on Railway

The production service is [marketplace](https://railway.com/project/42ea605d-03af-4d73-a0fe-5a2ef4bea645). It runs one Node process with a 500 MB volume at `/data`, port 8080 and a generated public domain. Keep it at one replica. The JSON store has one writer. Never commit or upload the data folder. Back up both data.json and master.key securely before replacing storage.

## Update the service

Run from the repository root with Node 24, npm dependencies installed and the Railway CLI signed in. Git pushes do not deploy automatically.

```sh
node scripts/package-marketplace.mjs
node scripts/test-marketplace.mjs
cd .marketplace-build
find . -type f
```

Check that only Dockerfile, server.mjs, token-budget.mjs, accounts.mjs, agent-chat.mjs, custom-api.mjs, ai-catalog.json, partner-access.mjs, screening.mjs, screening-owner.mjs and the static web files under apps/web/dist are present. From inside that directory only, run the following. The ignore override includes the compiled assets.

```sh
railway up . --path-as-root --no-gitignore --project 42ea605d-03af-4d73-a0fe-5a2ef4bea645 --environment production --service marketplace
```

Check [health](https://marketplace-production-016ad8f1.up.railway.app/health) and [listings](https://marketplace-production-016ad8f1.up.railway.app/api/local/listings). The smoke test uses a disposable store and mock provider. Provider charges are separate. The test deployment has no platform daily request caps. Set provider spending limits. Use a separate key per listing and revoke it at the provider to stop use.

Railway starts new workspaces on trial credit. Check [Plans](https://railway.com/workspace/plans) and switch to Free when the trial ends. Redeploy the latest successful image from the service dashboard if stopped. See [trial and free limits](https://docs.railway.com/pricing/free-plan).

## Provider sessions

Only onboard providers that authorize delegated access and implement the redemption endpoint contract below. Leave `DISFAP_PARTNERS` unset to keep partner inventory empty. AI listings continue to work. Set it on the server to a JSON array with one entry per exclusive seat. This example uses a placeholder secret and a reserved example domain.

```json
[{
  "id": "studio-1",
  "category": "Software",
  "provider": "Example Studio",
  "name": "Editing suite",
  "description": "One browser editing session",
  "minutes": 30,
  "launch": "https://studio.example/launch",
  "secret": "<replace with a random 32-byte secret>"
}]
```

Use a unique stable seat ID, a unique randomly generated secret shared only with the provider backend, an HTTPS launch URL, and a duration of 1–1440 minutes. Valid categories are Compute, Software and Streaming. The beta collects no payments. No consumer account credentials are needed.

1. The signed-in user selects a seat. DisFAP reserves it for 60 seconds and opens the provider page with `#offer=studio-1&code=...`. Read the fragment, clear it from browser history and pass the code to the provider's own backend. Keep it out of logs.
2. The provider backend sends a server-to-server POST to `/api/partners/studio-1/redeem` on the marketplace with `Authorization: Bearer <secret>`, JSON body `{"code":"..."}` and no browser Origin header. Reject any unsuccessful response.
3. On success, bind access to the returned opaque `session` and enforce the `expiresAt` Unix timestamp in milliseconds on every provider request. Terminate running sessions at expiry. Only the provider can enforce termination inside its service. Redemption is single-use. Resuming issues a new code for the same session and deadline.

One user can hold each seat at a time. The catalog releases stale reservations and expired seats based on server time. Removing an offer prevents new launches but does not revoke sessions already redeemed at the provider. This deployment supports a single server process.

## Owner-managed screenings

Generate a unique invitation per source on a trusted machine with Node 22 or later.

```sh
node -e "const c=require('node:crypto'), code=c.randomBytes(32).toString('hex'); console.log({code,digest:c.createHash('sha256').update(code).digest('hex')})"
```

Give the **code** privately to the owner. Configure only the **digest** on the server. Anyone with the code can claim the source until it is linked.

- For a local test, use an MP4 you have rights to show. Run `DISFAP_SCREENING_OWNER_DIGEST='<digest>' DISFAP_SCREENING_FILE='/absolute/path/clip.mp4' npm run local` from the repository root on macOS or Linux. On Windows set both environment variables before starting the pilot below.
- For a licensed provider, set `ownerDigest` on its Streaming offer in `DISFAP_PARTNERS`. The agreement and provider redemption requirements still apply. Use a separate offer ID per source. The invitation controls publication in DisFAP. It cannot authenticate a Netflix account or turn a consumer subscription into a rental.

Sign in and open **Marketplace → Streaming → Link** for the configured source. Paste the code, choose 1–60 minutes for test media or up to the configured partner duration, then select **Publish screening**. Only that account can change the duration or pause new rentals. Rotate the digest to transfer ownership or recover after account deletion. Removing the digest after linking keeps the source hidden. Unmanaged sources retain their original behavior.

Use another account to start playback. The local clock starts when the server grants the seat. A partner reservation locks the duration at launch and starts the clock on redemption. Pausing prevents new rentals and preserves existing reservations and deadlines. Each rental ends independently. A viewer can start another free rental while published. Local delivery stops at expiry, but previously received bytes cannot be revoked.

## Windows streaming pilot

On a Windows PC with Node 22 or later, open PowerShell in this project. Use only an MP4 you have rights to show. Keep it outside the web build and never include it in the Railway upload.

```powershell
npm.cmd ci
$env:DISFAP_SCREENING_FILE = (Resolve-Path "$HOME\Videos\demo.mp4").Path
npm.cmd run local
```

Open http://127.0.0.1:4173 in Edge, choose Streaming and sign in. Start the free screening. A second account in an InPrivate window should see the seat in use. Refresh to resume with the same deadline. The server releases the seat after one hour. The local server is loopback only. Closing the tab does not release the seat. This tests browser access and seat timing. It does not provide DRM or prevent copying or playback of already downloaded bytes. Leave the file variable unset on the public service.

Netflix and Prime Video requests record a removable interest flag on the signed-in account. They do not reserve a seat, contact either provider, or collect money. The flags are stored in the same private data file as user accounts. No export of private account records is required.

For a Streaming offer the operator must first obtain written permission for commercial hourly rentals and an approved playback integration. Record the authorization in the offer's server-side `agreement` object. Set `reference` to the contract identifier, `hourlyRentals` to true, `origin` to the exact HTTPS origin of the approved launch page, and `expiresAt` to the ISO UTC end date. These fields are operator attestations. DisFAP cannot independently verify a contract. Missing, expired or mismatched grants exclude the offer. The provider must enforce the returned expiry. The current beta does not support charging, revenue distribution or automated takedowns.

### Draft inquiry for each provider

Subject — India pilot for licensed, time-limited streaming access

Hello Partnerships team,

DisFAP is evaluating an India pilot in which unrelated viewers could purchase one hour of access funded by a participating subscriber. Would you permit this under a written commercial agreement? If consumer memberships are ineligible, do you offer a wholesale pass or voucher program for individual viewers?

We would use your official player and separate viewer identities. We would not receive subscribers’ passwords, MFA codes or browser sessions. Please advise on eligible content, territory restrictions, concurrent use, entitlement issuance and revocation, pricing, refunds and reporting. We would also like to know whether a sandbox and integration review are available.

Thank you,
DisFAP
