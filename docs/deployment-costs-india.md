# DisFAP deployment costs in India

16 December 2026 · Planning estimate · AWS Mumbai (ap-south-1) · 730 hours/month

**Launch the standalone marketplace first.** Allow ₹2,300/month with a custom domain, modest backups and a tax reserve. Allow ₹3,600 if you also fund the sample AI usage. For a business offering its own Linux desktops, plan around ₹61,400/month at 100 active desktop hours, before rights, labour, payments and AI. A provider that hosts its own sessions can remove the need for the entire desktop stack.

Prices below are **before tax** unless marked. USD converted at [Wise’s 15 December mid-market rate](https://wise.com/us/currency-converter/usd-to-inr-rate/history/15-12-2026) of ₹92.15. [AWS India charges 18% GST](https://aws.amazon.com/tax-help/india/). The 18% column applies the same reserve to all vendors for planning. Actual non-AWS taxes, exchange rates, card fees and available input credits depend on the invoice. Totals use unrounded numbers. These are list-price scenarios without promotional credits, not measurements of your accounts.

## What runs where

~~~mermaid
flowchart TB
  U[Browser] --> R[Railway • React and Node • ₹1,843 minimum]
  R --> D[500 MB persistent volume • accounts, keys, saved chats]
  D --> B[Encrypted off-site backup • ₹2]
  R --> A[AI provider • listing owner pays by usage]
  R --> P[Partner launch and redemption • negotiated price]
  U -->|Partner hosts playback or app| P
  U -->|Separate workspace login| O[OIDC provider]
  U -->|HTTPS and WebSocket| C[AWS • API, broker and guacd]
  C --> V[PostgreSQL, Redis and Vault]
  C -->|Private RDP| E[One Linux EC2 per session + gp3]
  E --> N[Private AWS endpoints • ₹12,243 per month]
  C -.-> S[Optional recordings • encrypted S3]
  R -.->|Future integration| G[Checkout, refunds and payouts]
~~~

The two browser paths are separate deployments. Running both does not connect their accounts, entitlements or billing. The AWS branch below adds to the marketplace only if you operate desktops. See the [marketplace guide](marketplace-railway.md), [deployment notes](../deploy/README.md) and [OIDC checklist](runbooks/oidc-production-onboarding.md).

## Monthly decision table

| Operating model | Before tax | With 18% reserve |
|---|---:|---:|
| Personal test, Hobby, generated domain, backup | ₹463 | ₹546 |
| Small public beta, Pro, custom domain, backup | ₹1,931 | ₹2,279 |
| Same beta, operator funds 1,000 chats and 100 images | ₹2,645–3,014 | ₹3,121–3,556 |
| Pro + private AWS Phase 0, no sessions | ₹16,040 | ₹18,928 |
| Pro + private AWS Phase 0, 100 hours | ₹17,326 | ₹20,445 |
| Pro + larger AWS design, 100 hours | ₹51,985 | ₹61,342 |
| Pro + larger AWS design, 500 hours | ₹61,158 | ₹72,167 |
| Pro + larger AWS design, 1,000 hours | ₹72,625 | ₹85,697 |

Rows are alternatives. Only the third funds AI. The last three include one full month of idle desktop capacity in addition to the active fleet. These are infrastructure budgets. The marketplace remains a single writer until migrated. No scenario includes a paid partner agreement.

## 1 · What to buy for the marketplace

One [Railway](https://docs.railway.com/pricing) service serves the compiled React site and Node API. Keep one process with the existing /data mount. The following is a light-traffic example, not reserved capacity.

| Meter | Assumed monthly use | INR |
|---|---|---:|
| RAM | 0.25 GB average × $10 | ₹230 |
| CPU | 0.05 vCPU average × $20 | ₹92 |
| Persistent storage | 0.5 GB × $0.15 | ₹7 |
| Outgoing traffic | 10 GB × $0.05 | ₹46 |
| Metered subtotal | $4.075 | ₹376 |
| Actual [Pro minimum](https://docs.railway.com/pricing/plans) including usage | Greater of $20 and usage | ₹1,843 |
| [Standard .com](https://pricing.registrar.cloudflare.com/?q=com) | $11.17 annually, ₹1,029 paid upfront | ₹86 |
| [S3 Standard Mumbai](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-south-1/index.csv) | 1 GB average encrypted backup × $0.025 | ₹2 |
| DNS on free plan, HTTPS, built-in accounts, basic platform logs | No separate paid product assumed | ₹0 |
| **Recurring equivalent** | **Pro + domain + backup** | **₹1,931** |

First month with full registration is ₹2,875 before tax or ₹3,392 with reserve. Twelve months at baseline cost about ₹27,344 including reserve. With the generated domain subtract ₹86/month. No separate Vercel, database server, GPU, Redis, Vault, AWS desktop or email delivery service is required for this version. Password recovery uses codes. The backup is a proposed addition. Automate consistent copies of data.json, protect master.key separately and test restoration. Small object requests cost pennies at this scale. Monitor volume use and migrate the JSON store to a transactional database before adding replicas or a financial ledger.

**Streaming bandwidth.** At 3 Mbps, 100 hours delivered by your server use roughly 135 GB, adding ₹622 metered usage, still inside Pro at this baseline. At 1,000 hours the total Railway charge becomes ₹6,596 before domain and backups. Partner-hosted playback avoids this media traffic. The local test player is not a commercial delivery system.

## 2 · AI, licensing and money movement

The key owner pays the provider. Count these charges once, only if you supply or reimburse the key. Rates match an example in [the catalog](../scripts/ai-catalog.json) and [request builder](../scripts/agent-chat.mjs).

| Feature | Price basis | INR before tax |
|---|---|---:|
| [Grok 4.3](https://docs.grok.com/developers/models/grok-4.3) chat or file | 2,000 input tokens at $1.25/M and 500 output at $2.50/M | ₹0.35 each, ₹346/1,000 |
| Longer chat | 10,000 input, 500 output | ₹1.27 each |
| [Imagine Image 2.0](https://docs.grok.com/developers/models/grok-imagine-image-2.0) | $0.04–0.08, quality and size unspecified by app | ₹3.69–7.37 each |
| [Imagine Video 1.5](https://docs.grok.com/developers/models/grok-imagine-video-1.5) | 5 seconds at 720p × $0.14 | ₹64.51 each |
| [Web search](https://docs.grok.com/developers/pricing) | $5 per 1,000 tool calls plus model tokens | ₹0.46 per call extra |
| Save or export existing text | No new generation | ₹0 model fee |

Retries, context, images and tool calls can change the bill. Testing has no platform daily request caps. At 50 generated clips per day over 30 days a listing could cost ₹96,758 before tax. Use separate provider budgets and disable costly modes until priced.

**Partners.** Compute, software and streaming seats require a provider with an approved launch and redemption integration. Obtain written commercial streaming rights. Get minimums, setup, seat/hour pricing, revenue share, refunds and support in writing. Neither consumer subscriptions nor interest flags supply those rights. A provider quote is a missing cost, not ₹0.

**Checkout.** The beta takes no payments. [Razorpay standard pricing](https://razorpay.com/pricing/) at 2% plus 18% GST on the fee gives ₹2,360 per ₹1 lakh collected. Verify merchant approval, payment method and marketplace split or payout fees separately. Build verified webhooks, idempotent entitlements, settlement reconciliation, refunds and owner payouts before taking money.

## 3 · Private desktop pilot in Mumbai

The [local Writer experiment](runbooks/low-cost-pilot.md) uses your computer as the controller and a public t4g.small, 20 GB gp3 and IPv4 for about ₹1.72 per running hour before transfer, local costs and tax. Keep it private. The hosted [Phase 0](../infra/terraform/phase0/main.tf) uses a different, x86 session template. Select Mumbai explicitly in place of us-east-1.

| Fixed or assumed baseline | Monthly basis | INR |
|---|---|---:|
| [Linux EC2](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv) t4g.small | 730 × $0.0112 | ₹753 |
| Host gp3 | 30 GB × $0.0912 | ₹252 |
| [Public IPv4](https://aws.amazon.com/vpc/pricing/) | 730 × $0.005 | ₹336 |
| [PrivateLink Mumbai](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonVPC/current/ap-south-1/index.csv) | 7 services × 2 zones × 730 × $0.013 | ₹12,243 |
| [KMS](https://aws.amazon.com/kms/pricing/) | 2 customer keys × $1 | ₹184 |
| AMI and backup snapshots | 20 GB billed blocks × $0.05 | ₹92 |
| S3 backups | 10 GB × $0.025 | ₹23 |
| [CloudWatch](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/ap-south-1/index.csv) | 2 GB logs × $0.67 before allowances | ₹123 |
| Endpoint processing | 10 GB × $0.01 | ₹9 |
| Image builds, alarms and small requests | $1 planning allowance | ₹92 |
| **AWS only, before desktops** | | **₹14,109** |

The host shares Caddy, nginx, API, broker, guacd, PostgreSQL, Redis and Vault. Benchmark memory and ARM compatibility. A t4g.medium adds ₹753/month. Budget ₹0 extra for an existing compatible OIDC provider or eligible [Cognito direct logins](https://aws.amazon.com/cognito/pricing/) within its free tier, excluding SMS and email. Verify token audience and login end to end.

The [endpoint set](../infra/terraform/modules/session-fleet/data.tf) includes SSM, SSM Messages, EC2 Messages, KMS, ECR API, ECR Docker and Logs. Each service across both zones costs ₹1,749/month. S3 uses a free gateway endpoint. Review actual dependencies before removing any. The $50 Terraform alert is lower than the $132.86 endpoint bill alone and does not stop spending. Private guests have no internet route. Online software requires separately designed, controlled access.

### How each desktop hour changes the bill

- One Linux t3.large at $0.0896/hour plus 20 GB gp3 at $0.0912/GB-month costs ₹8.49 per running hour. The [API](../services/api/src/cloud/provider.ts) overrides the [template](../infra/terraform/modules/session-fleet/launch-template.tf) disk default of 60 GB with 20 GB by default. Confirm the deployed image and disk size.
- Allow 10% extra runtime for boot, retries and cleanup. Budget ₹9.34 per active hour before transfer. One extra permanently idle desktop costs ₹6,195/month.
- At 3 Mbps average, each active hour sends about 1.35 GB. [Mumbai internet transfer](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/current/ap-south-1/index.csv) costs $0.1093/GB in the first paid tier after the [shared 100 GB allowance](https://aws.amazon.com/ec2/pricing/on-demand/). Assume all 100 GB available and same-zone desktop traffic. Each further hour then costs ₹22.93 including runtime, or ₹27.06 with GST.
- At 100 active hours, 110 running hours cost ₹908 compute and ₹25 disk. Another 35 GB costs ₹353. AWS totals ₹15,395. Measure actual WebSocket bytes, CPU credits, cross-zone traffic, idle time and peak simultaneous sessions before setting prices.
- Optional recordings at 0.25 GB/hour and 100 hours/month add 25 GB/month. After 12 months, 300 GB costs ₹691/month before requests. [Object Lock](../infra/terraform/modules/session-fleet/recordings.tf) defaults to 365 days. Expiry of retention alone does not delete files. Verify upload, access and deletion workflows. No recordings included above.

## 4 · A higher-availability desktop design for paying users

This proposed replacement for Phase 0 follows the [deployment requirements](../deploy/README.md). Do not add Phase 0 again. Capacity is a starting assumption, not a concurrency guarantee.

| Component | Monthly basis | INR |
|---|---|---:|
| Web, API and broker | 2 t4g.medium × 730 × $0.0224 | ₹3,014 |
| guacd workers | 2 t4g.medium, same rate | ₹3,014 |
| Vault Raft with TLS | 3 t4g.small in three failure domains | ₹2,260 |
| Seven system disks | 140 GB gp3 | ₹1,177 |
| [RDS PostgreSQL](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/ap-south-1/index.csv) | Multi-AZ db.t4g.small × $0.084/h + 20 GB × $0.262 | ₹6,134 |
| [ElastiCache Valkey](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonElastiCache/current/ap-south-1/index.csv) | 2 t4g.micro × $0.016/h, test Redis compatibility | ₹2,153 |
| [Application load balancer](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSELB/current/ap-south-1/index.csv) | $0.0239/h + 1 average LCU × $0.008/h | ₹2,146 |
| Public IP addresses | 2 load balancer + 2 NAT | ₹1,345 |
| Outbound access for private app servers | 2 NAT gateways × $0.056/h + 10 GB × $0.056 | ₹7,586 |
| Private desktop network | Same 14 endpoint interfaces + 10 GB processing | ₹12,252 |
| KMS including Vault auto-unseal | 3 keys | ₹276 |
| AMI snapshots, logs and S3 | 20 GB snapshots, 10 GB logs, 20 GB S3 | ₹756 |
| Operations allowance | $5 for small requests, builds and alarms | ₹461 |
| Spare workspace | 730 idle VM hours | ₹6,195 |
| **AWS baseline** | **Before active sessions and Railway** | **₹48,768** |

Assume two application and session zones, a third Vault voter with private connectivity, and NAT only for app egress. Right-size endpoints and NAT separately. Route media directly through the load balancer and broker. The 1 LCU estimate must be rechecked at higher bandwidth. No managed NAT is needed for the base Phase 0 scenario.

**Before a paid launch** validate real OIDC, cross-service identity and entitlement mapping, shared state for multiple brokers, database migration, publicly trusted HTTPS, backups, failover, VM cleanup, usage metering, licensing and payment settlement. The budget excludes Windows/RDS user licensing, GPUs, third-party applications, paid support, penetration testing, engineering and on-call staff. For a one-time implementation quote, price these work packages at agreed hours × rate plus partner setup and certification. For example, every 40 hours at an assumed ₹1,500/hour adds ₹60,000 once. No provider or labour quote is implied.

**Budget rule.** Add your chosen monthly row, operator-funded AI, partner minimums and overages, gateway and payout fees, support and applicable taxes. Divide by paid hours only after subtracting discounts and allowing for unused capacity. At 100 hours the larger combined design alone costs ₹613 per sold hour with reserve. At 1,000 it costs ₹86 if the assumed fleet handles the peak.
