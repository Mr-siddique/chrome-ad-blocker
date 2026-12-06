# CLAUDE.md

## What this is
A lightweight, privacy-first Chrome ad blocker (Manifest V3), written in plain JavaScript. It blocks
ads on general sites and on streaming platforms (Prime Video, JioHotstar, YouTube, VAST/VPAID players)
through declarativeNetRequest rules plus content scripts. `SPEC.md` is the source of truth for
behaviour and acceptance criteria.

## Layout
- `src/` – the extension (ES modules; `src/package.json` sets `"type": "module"`).
  - `background.js` service worker; `content-script.js`, `youtube-main.js`, `youtube-ads.js` entry points;
    `popup.*`, `options.*` extension pages; `manifest.json`.
  - `content/` – in-page ad detection and hiding (banner ads, player ads, platform detection).
  - `filters/` – per-platform filter definitions (general, Prime Video, JioHotstar, VAST/VPAID).
  - `utils/` – rule building, matching, storage, messaging, stats.
  - `youtube/` – YouTube main-world and response-stripping logic.
  - `rules/` – **generated** DNR rule JSON (see below).
- `tests/` – Jest: `unit/` (one file per source module), `integration/` (acceptance tests `at*`,
  flows), `performance/` (benchmarks and thresholds), `harness/` and `fixtures/` (shared helpers and
  HTML corpora), `manual/` (field logs, not run), `setup.js` (chrome.* mocks).
- `scripts/` – `build-rules.js` (regenerates `src/rules/*.json`), `validate-manifest.js`.
- `docs/`, `agents/`, `progress/` – architecture notes, agent role prompts, agent progress logs.

## Conventions
- ES2022, `const`/`let` only, no `eval`/`new Function` (MV3 forbids it), functions at most 30 lines in
  `src/` (ESLint enforces it). Clear names; comments explain why, not what.
- Hide ads non-destructively (marker attribute + stylesheet) rather than removing page nodes.
- Tests: Jest with the jsdom environment and the chrome mocks from `tests/setup.js`. A new or changed
  module in `src/` gets tests in `tests/unit/<module>.test.js`; cross-module behaviour goes in
  `tests/integration/`. Cover happy path and edge cases. Coverage must stay above the gate in
  `jest.config.js` (80% statements/lines/functions, 75% branches).
- Change filters in `src/filters/`, then run `npm run build:rules`; never hand-edit `src/rules/*.json`.

## Checks
Run after `npm ci`; the same commands as `.odin/checks.toml` and CI:
- `npm run lint`
- `npm test` (with `CI=true` it collects coverage and enforces the gate)
- `npm run benchmark` (fails if any p95 exceeds `tests/performance/perf-thresholds.json`)
- `npm run build`

Every change comes with tests, and all checks must pass.

## Do not touch
`.odin/`, `.github/workflows/`, `src/rules/*.json` except by regenerating them, `dist/`,
`node_modules/`, `progress/coverage/` and generated reports, `package-lock.json` unless the change
needs a dependency. Do not lower coverage or performance thresholds to make a check pass.

## Never start the app
No `npm run dev`, watch modes, browsers or loading the extension in Chrome. Use the checks only.
