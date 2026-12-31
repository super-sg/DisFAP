# Contributing to DisFAP

Use Node.js 22 or newer. Follow the [local quick start](README.md#run-locally) to try the app with the fake cloud provider. The [documentation index](docs/README.md) covers configuration, deployment, and operations.

## Find the right workspace

| Area | Where to work |
| --- | --- |
| Frontend navigation and session UI | [apps/web/src/](apps/web/src/) |
| HTTP routes and request contracts | [services/api/src/http/](services/api/src/http/) |
| Session lifecycle and state transitions | [services/api/src/sessions/](services/api/src/sessions/) and [state-machine.ts](services/api/src/state-machine.ts) |
| Database schema and migrations | [services/api/prisma/](services/api/prisma/) |
| Remote desktop gateway and protocol filtering | [services/broker/src/](services/broker/src/) |

Match the surrounding TypeScript style. Keep explicit `.js` extensions in service imports and place regression tests in the workspace's `test/` directory.

## Verify a change

From the repository root, run the same sequence as CI.

```bash
npm ci
npm run prisma:generate --workspace=@disfap/api
npm run typecheck
npm test
npm run build
```

You can run a single workspace with `npm test --workspace=@disfap/web`. PostgreSQL and Vault integration tests require separately configured test services. See the [database migration guide](services/api/prisma/migrations/README.md) and [API guide](services/api/README.md).

Use a clear `fix:` or `feat:` commit subject. In the pull request, describe the affected flow, note verification results, and include screenshots for visible changes.
