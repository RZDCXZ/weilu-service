# Prototype implementation

This file adds the prototype workflow and delivery checks to the product and visual contract in `../AGENTS.md`.

## Working loop

1. Start or reuse the local server yourself and open the affected route in the browser available to this environment. The step is complete when the current state and viewport are directly observable.
2. Build application UI in `src/`. Treat `../visual-targets/option-1-field-ledger.png` as the layout, anatomy, density and hierarchy reference; use `../DESIGN_SYSTEM.md` for exact reusable rules.
3. Recheck every affected route at its target desktop or tablet width and at 360/390 px when the change can reach mobile. The step is complete when there is no horizontal overflow, clipped primary action, overlapping navigation, unreadable wrapping, console error or warning.
4. Record page-specific findings and evidence in `design-qa.md`. Promote only a genuinely reusable product or visual decision to `../AGENTS.md` or its single-source design document.

## Delivery contract

Keep `.openai/hosting.json`, `worker/index.js`, `scripts/prepare-sites-build.mjs`, and `tests/sites-worker.test.mjs` compatible with a Sites handoff. Before handoff, run `npm run build` and `npm run test:sites`; completion requires `dist/client/index.html`, `dist/server/index.js`, `dist/.openai/hosting.json`, and a passing Sites test suite.
