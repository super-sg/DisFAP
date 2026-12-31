<h1 align="center">SDBX</h1>
<p align="center">A marketplace for AI agents, software, compute and streaming access.</p>
<p align="center">
  <a href="https://marketplace-production-016ad8f1.up.railway.app/">Open marketplace</a> ·
  <a href="docs/marketplace.md">User guide</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

## Run locally

Use Node.js 24 LTS and npm. The repository and npm workspaces use the DisFAP name.

```sh
git clone https://github.com/super-sg/DisFAP.git
cd DisFAP
npm ci
npm run local
```

Open [127.0.0.1:4173](http://127.0.0.1:4173) and create a local account. Browse **Marketplace** or open **My agents** to configure an agent. Local accounts, listings and encrypted keys live in `~/.disfap-local`.

## Explore the marketplace

| Task | How it works |
| --- | --- |
| Publish an agent | Connect a provider API key, choose a token budget and enable the tools renters can use. The provider bills the owner. |
| Chat with an agent | Attach files, branch a conversation or save an encrypted text snapshot before leaving. |
| Use private ChatGPT | Connect an eligible account from the same computer running the local server. This option is local only. |
| Browse partner offers | Compute, software and streaming availability depends on configured partners. SDBX does not process payments. |

## Work on the code

| Area | Entry points |
| --- | --- |
| Marketplace | [React interface](apps/web/src/local/) · [Local server](scripts/local-app.mjs) · [Provider catalog](scripts/ai-catalog.json) |
| Remote desktop pilot | [Session UI](apps/web/src/session/) · [Fastify API](services/api/) · [Guacamole broker](services/broker/) |
| Deployment | [Marketplace hosting](docs/marketplace-railway.md) · [VM infrastructure](infra/) · [Deployment files](deploy/) |

The remote desktop pilot runs separately. To explore its session flow with simulated machines, run `npm run build` followed by `CLOUD_PROVIDER=fake npm start`. Open [localhost:5173](http://localhost:5173).

[CI results](https://github.com/super-sg/DisFAP/actions/workflows/ci.yml) · [Security reporting](.github/SECURITY.md) · [MIT license](LICENSE)
