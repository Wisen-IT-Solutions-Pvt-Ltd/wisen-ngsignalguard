# Contributing

Thank you for helping to improve wisen-ngsignalguard.

## Setup

```bash
npm install
npm run playground          # demo app at http://localhost:4200
```

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Builds the library (Angular Package Format, partial compilation) into `dist/wisen-ngsignalguard`. |
| `npm run test` | All tests (Vitest with jsdom; SSR and package tests run in Node). |
| `npm run test:coverage` | Tests with coverage thresholds (95 % lines, 90 % branches). |
| `npm run test:integration` | Signal behaviour, mutations, identity, service and memory tests. |
| `npm run test:ssr` | Server rendering and hydration. |
| `npm run test:compatibility` | Installs the packed library into clean Angular 20, 21 and 22 projects at the same time, runs the tests, type-checks and builds a consumer app. Writes `reports/compatibility.json`. Pass `-- 22` for one version. Uses the tarball in `release/`; run `npm run build && npm run pack` first after a change. |
| `npm run lint` / `npm run typecheck` | ESLint with type information, and `tsc`. |
| `npm run benchmark` | Speed and memory; needs a build. Writes `reports/benchmark.json`. Close other programs first. |
| `npm run size` | Added bundle size; needs a build. Writes `reports/size.json`. |
| `npm run playground` / `playground:build` | Serves or builds the demo app. |
| `npm run pack:check` / `npm run pack` | Lists the package contents, or packs into `release/`. Neither publishes. |
| `npm run validate` | Type-check, lint, coverage, build, size and package check. |

## Guidelines

- Public Angular APIs only; `tests/compatibility/package.test.ts` checks this.
- Never change what a signal does: no extra equality calls, callback runs, notifications or dependencies.
- No timers, DOM access, storage or network code in the library.
- Every diagnostic needs a test, a stable code and an honest confidence.
- Never put state values into a diagnostic.
- Keep memory bounded and the core small; run `npm run size` before and after.
- Update the README, `docs/` and `CHANGELOG.md` with behaviour changes.
