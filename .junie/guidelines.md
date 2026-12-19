# SkyDraft — guidelines for JetBrains Junie (and any coding agent)

SkyDraft is a zero-dependency static web app (ES modules, HTML, CSS) served straight from the
repository root by GitHub Pages. No bundler, no framework, no runtime npm packages.

## Commands

- Test everything: `node --test tests/*.test.mjs` (Node 22+, 30 tests: rules, analysis, model, data integrity, UI smoke).
- Serve locally: `python3 -m http.server 8080` → http://localhost:8080
- Rebuild data (needs `data/raw/` from the fetch scripts):
  - `python3 scripts/fetch_leaguepedia.py` (paced Cargo API fetch)
  - `python3 scripts/fetch_assets.py` (Data Dragon + Meraki champion metadata)
  - `python3 scripts/build_dataset.py` → `src/data/{games,champions,teams,tournaments,meta}.json`
  - `python3 scripts/train_model.py` → `src/data/model.json`

## Conventions

- `src/core/*.js` is pure logic (no DOM) and must stay importable in Node. Add a test for every rule or formula change.
- `src/ui/*.js` renders HTML strings from state. Event handling is delegated in `bindScout` / `bindDraft`; keep `data-*` hooks stable.
- Never mutate state in place in core functions — return new objects (the draft state machine relies on this).
- All numbers surfaced to coaches must carry a sample size (n / N). Do not add claims without evidence chips.
- Champion indices are positions in `src/data/champions.json`; teams in `teams.json`; tournaments in `tournaments.json`.
- Respect the rules in `src/core/rules.js` (standard 20-step pro draft order, global Fearless default). The Leaguepedia
  2025–2026 data verifies global Fearless: 0 repeated picks across 1,959 series.
- Do not commit `data/raw/` or add secrets. Keep the app free of third-party runtime scripts.
- Keep `docs/METHODOLOGY.md` in sync when the model or dataset changes.
