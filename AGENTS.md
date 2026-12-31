# Repository Guidelines

## Project Structure & Module Organization

DisFAP uses npm workspaces. The React and Vite frontend lives in `apps/web/src/`. The standalone marketplace keeps its components, CSS modules, and artwork in `apps/web/src/local/`. The remote workspace UI lives in `apps/web/src/session/`.

The Fastify API in `services/api/src/` manages listings, sessions, and cloud resources. Prisma schemas and migrations live in `services/api/prisma/`. The remote desktop broker lives in `services/broker/src/`. Each workspace has a sibling `test/` directory alongside `src/`. See `docs/runbooks/` for operational procedures and `infra/` for Terraform and Packer.

## Build, Test, and Development Commands

Run commands from the repository root with Node.js 22 or newer.

- `npm ci` installs dependencies from the lockfile.
- `npm run prisma:generate --workspace=@disfap/api` generates the Prisma client before typechecking or testing.
- `npm run local` builds and serves the standalone marketplace at `http://127.0.0.1:4173`.
- `npm run build` compiles all workspaces. Run it before `npm start`, which starts the API, broker, and Vite development server.
- `npm run typecheck` checks strict TypeScript across workspaces.

## Coding Style & Naming Conventions

Use two-space indentation, single quotes, and semicolons. Follow existing NodeNext imports with explicit `.js` extensions in service TypeScript. Use PascalCase for React components, matching names for CSS modules, and kebab-case for service files such as `create-session.ts`. Match surrounding formatting. The root package defines no lint or format command.

## Testing Guidelines

Run `npm test` for all Vitest suites or `npm test --workspace=@disfap/web` for frontend changes. Name tests `*.test.ts` or `*.test.tsx`. Add regression tests for changed behavior. CI sets no numeric coverage threshold.

For standalone marketplace changes, run `node scripts/package-marketplace.mjs` followed by `node scripts/test-marketplace.mjs`.

## Commit & Pull Request Guidelines

Follow recent commit subjects such as `fix: make marketplace entry points clear`. Use `feat:` for features and `fix:` for corrections. Describe the affected flow, link relevant issues, list verification commands, and include screenshots for UI changes.

## Security & Configuration

Keep credentials out of Git. Check `.env` before starting the full stack. Use `CLOUD_PROVIDER=fake npm start` for offline development. Real AWS mode can launch billable instances and terminate expired or untracked managed instances.
