# DisFAP Gemini research-access implementation plan

**Status:** The custom-app browser path is implemented through server-side
session metadata and guest autostart. The deployed session fleet defaults to
deny-all egress; an operator must configure an explicit egress allowlist for
the app host before a cloud guest can reach it. Rebuilding and validating the
hardened AWS image, live AWS acceptance, and optional research usage
measurements remain deployment work. The individual provider-seat listing
workflow is implemented, but provider-side invitations and seat revocation
remain manual. The native Gemini API alternative is not implemented.

## Objective

Let a renter use an owner-funded Gemini capability through a DisFAP session,
with the owner authorizing and paying for the capability. Distinguish the
Gemini consumer web app from a custom app powered by Gemini:

- **Gemini web/app account sharing:** do not implement account-password,
  passkey, MFA-code, browser-cookie, or authenticated-profile handoff from an
  owner's personal Gemini account to renters. Google describes its software
  license as personal and non-assignable, and its Terms say users may not lease
  or make its applications available to third parties.
- **Owner-funded custom Gemini app (recommended research path):** the owner
  creates or deploys a custom, task-specific app using Gemini. The app's server
  keeps its own Gemini API credential; renters use the custom app through a
  DisFAP remote browser session. Google AI Studio documents this model: a
  shared app can call Gemini with a server-side key, and calls count against
  the app owner's usage limits.
- **Direct Gemini API integration in DisFAP (later option):** build a
  professional/business research application using Google's documented API
  path, after confirming the intended end-user model and terms. Do not expose
  or transfer the owner's developer credential to a renter.

The user's research-only context is assumed. This plan does not add a privacy
program or production data-retention controls. It still keeps credentials out
of renter browsers because the supported custom-app pattern requires a
server-side key and a browser-visible key would not work as intended.

## Provider constraints checked 2026-12-10

Google's current Terms of Service describe Google software licenses as
personal and non-assignable and say the applications may not be distributed,
sold, or leased to third parties. The Gemini developer API has separate
Additional Terms: API/AI Studio use is for professional or business purposes,
not consumer use; API clients must be 18+ and within supported regions; users
in the EEA, UK, and Switzerland require paid services; developer credentials
must remain confidential; and API clients must not substantially replicate the
API and then offer that API-equivalent to third parties. The terms do not
provide a consumer-Gemini MFA-to-renter handoff mechanism.

AI Studio's documented custom-app flow is a closer fit for the desired
owner-funded research experience: the owner's app keeps `GEMINI_API_KEY`
server-side, can be shared with end users, and consumes the owner's Gemini
usage. The custom app must be more than a thin clone of the Gemini API and must
meet the owner's applicable Google terms.

Sources:

- [Google Terms of Service](https://policies.google.com/terms), account
  responsibility and software license sections.
- [Gemini API Additional Terms](https://ai.google.dev/gemini-api/terms), age,
  use, region, paid-services, and developer-credential restrictions.
- [Google APIs Terms](https://developers.google.com/terms), end-user,
  developer-credential, API-client, and sublicensing terms.
- [Build apps in Google AI Studio](https://ai.google.dev/gemini-api/docs/aistudio-build-mode),
  server-side secrets, deployment, app sharing, and usage charged to the app
  owner.
- [Sign in to Gemini Apps](https://support.google.com/gemini/answer/13278668),
  account types and user sign-in requirements.

This is an engineering plan, not Google's approval of a specific business
model. If the research specifically requires sharing a consumer Gemini login,
the prerequisite is written permission or a provider-supported entitlement
that explicitly allows it; otherwise that branch stays out of scope.

### Provider-approved individual seats

DisFAP can open a provider sign-in page for a renter who has already been
assigned their own seat in an organization plan. The owner must confirm that
the provider plan allows the study's participant and temporary-access model,
then invite the renter's own provider identity outside DisFAP. The renter
authenticates and completes MFA as themselves. DisFAP does not collect the
owner's credentials, automate provider invitations, verify a seat, or revoke
provider access. See the [provider-seat access checklist](./provider-seat-access-checklist.md)
for the manual process and outstanding validation.

## Recommended implementation: owner-funded custom app URL

### Stage 0 — Reconcile the existing browser slice

The current branch already adds a `web-browser` profile, an HTTPS URL field,
and a local-evaluation Firefox launcher. The owner form says the renter signs
in themselves. Retain that behavior as “bring your own account” for ordinary
sites. For Gemini research listings, make the form call the URL an **owner's
custom Gemini app URL**, not a Gemini account or credential. Add a clear
instruction that owners create/deploy the custom app in Google AI Studio or
their own authorized hosting environment and manage the Gemini key there.

Files already touched by the browser slice include:

- `apps/web/src/session/OwnerListingForm.tsx`
- `apps/web/src/api/client.ts`
- `services/api/src/http/routes/marketplace.ts`
- `services/api/src/orchestrator/two-thread-orchestrator.ts`
- `services/api/src/sessions/create-session.ts`
- `services/api/src/cloud/disk-injector.ts`
- `services/api/src/cloud/cloud-init-injector.ts`

### Stage 1 — Make the URL-launched browser work on production images

The current browser launcher is only in `CloudInitInjector`, an evaluation
path. A real AWS launch uses the hardened Packer image and verified guest
provisioning, so the browser profile and app URL currently do not survive that
boundary.

Implementation work:

1. Install and pin a supported browser in `infra/packer/provision/install-workspace.sh`.
2. Extend the server-side session credential package in
   `services/api/src/credentials/credential-issuer.ts` and
   `services/api/src/guest/vault-credential-source.ts` to carry only the
   non-secret profile id and validated app URL needed at guest boot.
3. Extend `services/api/src/guest/provisioning-package.ts` and
   `infra/packer/provision/guest/dfap-provision.sh` with matching validation
   and an autostart entry that opens the URL in the fresh session's browser
   profile.
4. Keep the URL HTTPS-only, bound its length, and reject userinfo. Do not put
   any Google login credentials or API keys in guest user-data, browser command
   arguments, desktop files, or the renter-facing session response.
5. Confirm the existing pixel-only RDP session can display and interact with
   the browser. The browser profile must be new for each renter VM; do not
   clone cookies from an owner login.

Acceptance: a renter can reach the owner's custom-app URL in local evaluation
and a production-style guest image, then use the custom app without seeing the
owner's Gemini API credential.

**Network prerequisite:** session VMs have default-deny egress. Before cloud
acceptance, the operator must add a narrowly scoped HTTPS rule for the
owner-confirmed app destination to `session_egress_allowlist`. The current
Terraform interface accepts CIDR destinations, not hostnames, and does not
resolve or dynamically track app DNS. Do not replace this with unrestricted
internet egress; if the host cannot be safely represented by a stable narrow
CIDR, cloud browsing remains disabled until a domain-aware egress gateway is
available.

### Stage 2 — Owner listing workflow for a custom Gemini app

1. Add a listing kind such as `custom-ai-app` rather than describing it as a
   Gemini subscription/license.
2. Collect: app name, owner-provided HTTPS app URL, version/description,
   hourly price for the DisFAP workspace, and maximum rental duration.
3. Do not collect a Google password, MFA code, Google session cookie, or raw
   Gemini API key in the marketplace form.
4. Explain that Google AI Studio/Cloud usage is billed to the app owner and
   that DisFAP charges the renter separately for the remote workspace. The
   owner must set their own provider budget and quota.
5. Validate HTTPS and normalize the URL. For a research-only first release,
   permit only an owner-confirmed HTTPS URL. A later hosted deployment should
   require an owner-domain allowlist and verify the destination again at
   session start to reduce redirects to unexpected sites.
6. Store listing metadata in the existing marketplace. Store no web login or
   browser state.

### Stage 3 — Renter experience and entitlement

1. The renter browses the custom-app listing, selects a bounded workspace
   duration, and starts the existing isolated Linux session.
2. The Firefox profile opens the listed custom app URL. The renter interacts
   through the current pixel tunnel; browser cookies and local state are
   confined to that renter's disposable VM.
3. At lease expiry or explicit end, call the existing session teardown path.
   The browser profile is destroyed with the VM, and the listing's exact rental
   generation is released by the current rental lifecycle.
4. If the custom app separately asks its users to sign in, the renter uses a
   renter-specific account supported by that app. Never inject the listing
   owner’s identity into the app.

### Stage 4 — Research measurements

Add an optional study metadata record separate from credentials:

- study/cohort id, listing id, renter pseudonymous DisFAP id, session id,
  start/end time, selected duration, and whether app startup succeeded;
- app-side request counts and model/timing fields only if the custom app
  exposes them through a documented callback or export;
- no Google password, MFA code, API key, session cookie, prompt text, or model
  output in DisFAP audit events.

The current integration records DisFAP session rental/compute usage only. It
does not infer or meter model usage; provider consumption remains visible to
the custom-app owner through their provider project.

For a technical study, collect synthetic prompts and record time-to-ready,
browser usability, session teardown latency, and owner-side Gemini quota
consumption from Google AI Studio/Cloud reporting. Do not try to infer Gemini
billable usage from VM wall-clock time.

### Stage 5 — Test/deployment sequence

1. Use a dedicated Google research project and a purpose-built custom app, not
   a researcher's primary Google account or a copied consumer Gemini session.
2. Test locally with a mock custom-app URL and the existing fake cloud.
3. Build a Packer image containing the browser and test the guest package
   contract in a disposable AWS account.
4. Verify URL validation, browser startup, normal rental, concurrent-rental
   rejection, end-session, max-duration expiry, owner listing release, and
   reaper recovery.
5. Enable real IdP, database migrations, Vault, guest provisioning, and AWS
   only after their existing production gates are completed.
6. For EEA/UK/Switzerland participants, confirm the custom app's API service
   is paid-tier as required by the Gemini API terms. Restrict the API-backed
   service to users 18+ and supported regions if it directly uses Gemini API.

## Alternative: native Gemini API in DisFAP

This is a separate product, not access to the Gemini website. It would require
a purpose-built research application (for example, a document-analysis or
experiment workflow), not a generic endpoint that simply mirrors the Gemini
API.

1. Confirm with Google that the specific application is an allowed API client,
   especially for third-party renters and the intended geography.
2. Have the project operator configure a dedicated paid Google Cloud project
   credential or approved service identity. A Cloud console MFA ceremony is
   performed by that operator when setting up the project; it is not replayed
   for each renter request.
3. Store the server credential in Vault under a dedicated integration path;
   add scoped Vault policy and an owner/admin-only configuration route. Never
   transmit it to the web frontend or VM.
4. Implement a Gemini adapter behind a provider interface in the API; the
   adapter enforces model allowlists, request size/output bounds, region and
   age eligibility, provider errors, and per-renter quota.
5. Add a DisFAP AI page that makes the business-purpose research workflow
   explicit. Authenticate every renter with the existing DisFAP identity layer
   and account for usage separately from desktop rental billing.
6. Store per-session usage totals, not prompt bodies, in the first research
   version. Reconcile requests, tokens, latency, provider-reported billing,
   and rate-limit outcomes against the Google Cloud project report.
7. Add kill switches for the provider integration, project key rotation, and
   study shutdown.

Do not use one person's Gemini consumer subscription, Google AI Studio unpaid
quota, or a pool of personal API keys as a shared renter quota. The current API
terms distinguish professional/business API use from consumer use, require
confidential developer credentials, and prohibit bypassing usage limits.

## Out of scope

- Collecting, encrypting, proxying, or replaying an owner's Google password,
  passkey, MFA code, recovery code, OAuth refresh token, or browser cookie.
- Taking a disk/browser-profile snapshot after an owner signs into
  `gemini.google.com` and handing that signed-in profile to renters.
- Sharing a single Google Workspace seat/login among renters.
- Building a generic paid Gemini API proxy or a thin Gemini clone without
  confirming that the exact client and use case are allowed.
- Privacy certification, production retention commitments, and formal legal
  review; those are outside this research plan, though Google API obligations
  still apply to any deployed integration.
