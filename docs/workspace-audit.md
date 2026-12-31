# DisFAP workspace and commercial review

## Decision

Keep the desktop marketplace in a private pilot. Sell isolated, short-lived access to training labs where a learner can finish the task without exporting a file. The buyer is a training provider who wants a consistent environment for a cohort. Test whether reduced setup time and support requests justify the price. A general document editor that destroys the learner's work has weak repeat value. A service built on renting other people's subscriptions also depends on rights the owner may never have received.

Start with a spreadsheet exercise using non-sensitive sample data. Compare a browser lab against local installation for the same exercise. Record setup minutes, completion rate, failed launches, support time, useful minutes, termination lag and actual cloud spend. Ask the instructor to buy a second cohort at the calculated price. Before expansion, target two paying repeat buyers, 95% successful starts, a 90-second p95 to first usable app and verified cleanup of every instance. These are proposed thresholds. No customer demand or latency measurements have been established.

## Cost test

The seed price of $0.05 per hour is a demo value. For a one-hour booking it leaves just $0.02 for all variable costs at a target 60% contribution margin, even before percentage fees. A five-minute support interaction at an assumed $12/hour costs $1 on its own. One such incident per 20 bookings consumes the entire $0.05 average revenue.

Calculate a minimum price per completed lab as follows.

    C = (compute + storage + public IP + transfer + broker + license + support
         + failed starts + refunds + fixed transaction fees) / completed labs
    minimum price = C / (1 - percentage fee - target contribution margin)

Use the same cohort and time window for every numerator. Include idle time and shutdown lag. If 100 completed labs cost $30 in total, with an assumed 3% fee and 60% margin, the floor rounds up to $0.82 per lab. At $1, contribution is $0.67 per lab. Fixed costs of $200/month then require 299 monthly completions to break even. These are sensitivity examples. Replace with invoices, payment terms, tax treatment and measured demand. Reconcile session IDs to EC2, volume and transfer charges. Avoid double counting expenses already allocated to a lab. See [cost inputs](deployment-costs-india.md).

## Rights register

A profile starts an application. It does not enforce single-app confinement. A VM, a hidden password, sequential use, a floating seat or customer ownership alone does not establish third-party hosting rights. Review the applicable order form, region, software version, attached assets, fonts and plug-ins. Review distribution obligations separately before giving anyone installation media or a machine image.

| Supplier or project | Decision for this pilot | Basis and remaining conditions |
|---|---|---|
| The Document Foundation | Enable Writer, Calc, Impress and Draw | [LibreOffice business FAQ](https://business.libreoffice.org/faq/) supports business use. Charge for managed infrastructure. Preserve notices and avoid suggesting endorsement. |
| GIMP | Enable the stock Linux package | [GIMP sale guidance](https://www.gimp.org/about/selling.html) explains commercial redistribution and source obligations. Check artwork and add-ons separately. |
| Krita Foundation | Enable the stock Linux package | [Krita license](https://krita.org/en/about/license/) permits commercial use. Check bundled resources and any image redistribution. |
| Blender Foundation | Candidate only | [Blender license](https://www.blender.org/about/license/) describes GPL coverage. Validate graphics requirements and GPU economics before listing. |
| Microsoft | Contract route only | [SPLA](https://www.microsoft.com/en-us/licensing/licensing-programs/spla-program) covers eligible hosted products under program terms. Verify the actual SKU, hosting location, access licenses and reporting with a reseller. No blanket Office or Windows entitlement. |
| OpenAI | Review a distinct API application | [Services Agreement](https://openai.com/policies/services-agreement/) distinguishes end-user applications from reselling accounts. Block shared sign-ins and raw key resale. Check marketplace and third-party key custody terms before monetizing. |
| Adobe | Exclude individual seat rental | [General terms](https://www.adobe.com/legal/terms.html) restrict shared licenses. Obtain express coverage for the proposed external users. |
| Autodesk | Exclude public rentals | [General terms](https://www.autodesk.com/company/terms-of-use/en/general-terms) restrict service bureau and third-party access. Require applicable express permission. |
| JetBrains | Hold pending separate rights | [Toolbox organization agreement](https://www.jetbrains.com/legal/docs/toolbox/license/) governs authorized users and subscription use. Verify hosted external access in writing. |
| Independent vendors | Seek an explicit metered hosting agreement | [AWS License Manager](https://docs.aws.amazon.com/license-manager/latest/userguide/seller-issued-licenses.html) can meter seller-issued entitlements. It cannot grant rights the seller did not issue. |

Review [GPLv3 section 0](https://www.gnu.org/licenses/gpl-3.0.en.html) for remote interaction versus conveying a copy. The table is initial screening evidence. No vendor approvals were obtained. For proprietary software require the signed grant, SKU, territory, permitted user class, concurrent limit, expiry, billing basis and revocation method. Check at publish and rent, block expired grants, and log the grant version used. Until those controls exist, restrict publishing to trusted operators and exclude unreviewed third-party inventory. Apply the same review to video exhibition and agent providers.

## Engineering findings and remaining release gates

| Priority | Area and evidence | Required exit test |
|---|---|---|
| P0 | Production guest identity is explicitly disabled in services/api/src/config.ts. Evaluation cloud-init carries a disposable password in EC2 user data. | Validate the instance-bound production path on AWS, including wrong instance, replay and expiry rejection. Keep the production guard until independently verified. |
| P0 | scripts/start-all.mjs has development identity and key defaults. The integrated marketplace and VM API have separate identities. | Use a single authenticated subject and tenant mapping, disable demo headers, verify cross-tenant denial, rotate production secrets and test revocation before exposing any endpoint. |
| P0 | The pilot allows public RDP from one address. The guest can still use application features and networks. A screen can be captured. | Use private broker networking, restrict guest egress and metadata access, test channel isolation and remove claims of absolute data protection. Test all apps with dummy data. |
| P0 | services/api/src/http/routes/marketplace.ts also accepts general software and browser listings. An app allowlist alone cannot verify entitlement. | Require an entitlement decision for each paid listing and launch, including direct API calls. Reject unapproved URLs, seat sharing and unverified inventory. |
| P0 | The pilot reaper depends on API and AWS availability. The shutdown timer depends on guest startup. | Independently reconcile managed instances after a broker crash, alarm on excess lifetime and implement a fleet cost ceiling. Verify termination and volume deletion after each live test. |
| P1 | Installing packages on demand introduces boot and memory risk, particularly Krita on t4g.small. The Packer image includes multiple apps. | Bake and test a versioned image, check architecture compatibility, app readiness, reconnect and application exit. Isolate per-app images where access must be restricted. |
| P1 | Application rental amounts do not prove collection, settlement or refunds. | Reconcile payment, rental generation and cloud usage. Test duplicate callbacks, failed startups, partial sessions, disputes and refunds before payouts. |
| P1 | Local agents, partner passes and screening run through separate scripts. The standalone build omits the VM API. | Rehearse encrypted backup and restore, test concurrent limits across processes, document retention and deletion, and verify recovery after token or storage failure. |
| P1 | infra/terraform, Packer, deploy and production integrations need environment checks. | Review scoped IAM and a staging plan, build the AMI, exercise TLS, live desktop pixels, database restore, key rotation and rollback. Never apply an unreviewed production plan. |

## Repeat the audit after changes

Run Prisma generation, typecheck, tests, build, npm audit, standalone packaging and smoke tests. Exercise database races on a disposable migrated PostgreSQL database and Vault wrapping on a throwaway Vault server. Run node scripts/test-pilot-network.mjs before any cloud pilot. For each profile, record the image ID, first usable frame, connection recovery, expiry, final EC2 state, deleted volume and invoice match. A rendered script or open TCP port alone cannot establish successful desktop delivery. Recheck the relevant contract and unit economics on each change of software, customer class, region or price.
