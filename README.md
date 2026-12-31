<h1 align="center">DisFAP</h1>

<p align="center"><strong>Distributed Federated Access Platform</strong></p>
<p align="center">On-demand remote workspaces and owner-published apps in the browser.</p>

<p align="center">
  <a href="https://github.com/super-sg/DisFAP/actions/workflows/ci.yml"><img src="https://github.com/super-sg/DisFAP/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-0969da" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#run-locally">Quick start</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

![DisFAP marketplace showing Linux and Windows workspace templates in the local demo](docs/assets/workspace-marketplace.webp)

## What you can do

| | |
| --- | --- |
| **Launch a remote workspace** | Open a temporary Linux or Windows desktop through a browser. The session broker streams the desktop and captures keyboard and pointer input. |
| **Publish and rent apps** | Owners can list licensed software, an HTTPS app they run, or access to an individually assigned organization seat. Renters choose a duration and launch from the marketplace. |
| **Offer owner-funded AI** | Publish a DisFAP-hosted chat backed by a server-side provider key or list an AI app you host. See the [native AI](docs/runbooks/native-ai-page.md) and [LibreChat](docs/runbooks/owner-api-app-librechat.md) guides. |

In the remote desktop flow, the control plane allocates the VM and mints a short-lived connection handle. The broker redeems the handle, obtains the session credential server-side, and connects to the guest through Guacamole. See the [security model](docs/security.md) for the isolation controls, scope, and operating assumptions.

## Run locally

Use **Node.js 22+** and npm. From a fresh clone:

```bash
npm ci
npm run build
CLOUD_PROVIDER=fake npm start
```

Open [localhost:5173](http://localhost:5173) and select a demo role. The default development configuration uses in-memory services and simulated VMs, so you can explore the marketplace and session lifecycle without AWS, Docker, or PostgreSQL. To connect to an actual remote desktop, follow the [first AWS session guide](docs/runbooks/aws-first-session.md).

The [hosted preview](https://web-azure-psi-30.vercel.app/) shows the landing page. Marketplace and account flows need a connected backend.

## Repository layout

| Path | Contents |
| --- | --- |
| [`apps/web`](apps/web/) | React and Vite app, marketplace, and session interface |
| [`services/api`](services/api/) | Fastify control plane, Prisma data layer, billing, and VM lifecycle |
| [`services/broker`](services/broker/) | WebSocket gateway and Guacamole protocol filtering |
| [`infra`](infra/) | Terraform fleet infrastructure and Packer images |
| [`deploy`](deploy/) | Deployment configuration and reference stacks |
| [`docs`](docs/README.md) | Architecture, operations, and project history |

See the [contributor guide](CONTRIBUTING.md) for tests and development conventions or [report a vulnerability privately](.github/SECURITY.md).

DisFAP is released under the [MIT License](LICENSE).
