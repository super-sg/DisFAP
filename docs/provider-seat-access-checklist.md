# Provider seat access checklist

This workflow lets an owner fund access through a provider-approved
organization plan while each renter uses a separate provider identity. It does
not transfer the owner's login, MFA, cookies, or browser profile.

## Implemented in DisFAP

- [x] Let owners list a ChatGPT, Gemini, or Claude organization seat.
- [x] Store the provider label separately from encrypted guest credentials.
- [x] Open the provider's canonical HTTPS sign-in page in a fresh renter
  browser profile.
- [x] Tell owners to assign an individual renter seat before the session and
  tell renters to sign in with their own provider identity.
- [x] Reject provider credentials on browser listings; do not collect provider
  passwords, MFA codes, API keys, or cookies.
- [x] Keep provider seat charges separate from DisFAP workspace charges.

## Required manual steps before launch

- [ ] Confirm the provider's current organization-plan terms permit the
  intended participant and temporary-access model. A marketplace listing is
  not provider authorization.
- [ ] Invite the renter's own provider identity and assign an individual seat
  outside DisFAP. Do not share an owner's personal account or a seat/account
  among renters.
- [ ] Ensure the renter can complete their own provider authentication and MFA.
- [ ] Tell the renter how to handle provider-side data, history, and acceptable
  use for the study.
- [ ] After the rental, remove/revoke the provider seat when the provider plan
  and study process require it. DisFAP currently does not do this.

## Not automated or deployment-verified

- [ ] Provider seat invitation, entitlement verification, and revocation. No
  provider administration credentials or provider management API integration
  are configured.
- [ ] Production browser image validation and live AWS acceptance.
- [ ] Outbound HTTPS configuration. The session fleet denies egress by default;
  operators must configure a narrowly scoped allowlist for the provider's
  sign-in and authentication endpoints.
- [ ] Provider-side usage reporting or reconciliation. DisFAP meters workspace
  rentals, not ChatGPT/Gemini/Claude use.

## Validation

- [ ] Test with separate organization-managed provider identities, including
  each renter's own MFA. Do not use the owner's personal provider account.
- [ ] Verify login completion, intended access, session teardown, and
  provider-side seat revocation in a provider-approved test workspace.
