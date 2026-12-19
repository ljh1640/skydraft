# SkyDraft — Fearless Draft war room for League of Legends coaches

**Cloud9 x JetBrains: Sky's The Limit Hackathon 2026 · Category 2 (LoL): Macro Scouting & Draft Management System**

[![Live demo](https://img.shields.io/badge/demo-live-4cc9ff)](https://ljh1640.github.io/skydraft/)
[![Tests](https://img.shields.io/badge/tests-30%20passing-3ddc97)](tests/)
[![License: MIT](https://img.shields.io/badge/license-MIT-8b7cff)](LICENSE)
[![Data](https://img.shields.io/badge/data-4%2C936%20pro%20drafts-ffd166)](docs/DATASET_CARD.md)

> **Scout smarter. Draft sharper.**
> Turn 4,936 real 2025–2026 tier-1 pro drafts into a pre-match scouting report, a series-aware Fearless Draft tracker, and a live win-probability model — in one browser page with zero dependencies.

**Live app:** https://ljh1640.github.io/skydraft/

![SkyDraft opponent scouting view](docs/screenshots/scout.png)

## What it does

| View | For coaches | Powered by |
|---|---|---|
| **Scout** | "What does T1/Gen.G/pick-an-opponent actually do — and how do we punish it?" Insight cards (top pick, first-pick tell, ban map, Fearless shift, side split, pool depth) with evidence chips, pick/ban boards, Game 1 vs Game 3+ comparison, a counter-plan checklist, and a sortable champion-pool table. Filters: opponent, league, season, their side, game number. | `src/core/analysis.js`, `src/core/insights.js` |
| **Draft Room** | "Where are we in the series, what is locked by Fearless, and what should we pick?" A 20-step pro draft board for both sides, Bo3/Bo5 series score, automatic **global / per-team Fearless** lock tracking across games, a live win-probability bar with per-pick deltas, and an advisor (pick impact from the model, opponent likelihoods from scouting data). Everything is saved in `localStorage`; copy a series summary with one click. | `src/core/rules.js`, `src/core/winprob.js` |
| **Model & Data** | "Where do the numbers come from and how good are they?" Full provenance, the Fearless verification (0 repeats in 49,360 picks), cross-validation and temporal hold-out metrics, calibration table, champion weights and limitations. | `scripts/`, `src/data/model.json` |

### Scout view

![Scout view — insight cards](docs/screenshots/scout.png)

![Scout view — pick/ban boards and Fearless shift](docs/screenshots/scout-boards.png)

### Draft Room

![Draft Room — board, timeline and live win probability](docs/screenshots/draft.png)

![Draft Room — advisor and champion picker with Fearless locks](docs/screenshots/draft-picker.png)

### Model & Data

![Model & Data view](docs/screenshots/model.png)

## Data

- **4,936 games · 1,959 series · 73 tournaments · 78 teams · 164 champions · 35 patches**, 2025-01-12 → 2026-11-14
- Source: **Leaguepedia** `ScoreboardGames` via the Cargo API (paced fetcher in `scripts/fetch_leaguepedia.py`)
- Scope: LCK, LPL, LEC, LCS, LTA, LCP, Worlds, MSI, First Stand and Esports World Cup — tier-1 only
- Champion portraits and ids: **Riot Data Dragon 16.24.1** · positions: Meraki Analytics
- Pipeline verification: **every 2025–2026 series in the dataset followed global Fearless Draft**
  (0 champion repeats across 49,360 picks in 1,959 series) · blue side won 53.87% of games

More: [`docs/DATASET_CARD.md`](docs/DATASET_CARD.md)

## Model

```
logit P(blue wins) = 0.189 + rating(blue) − rating(red) + Σ w(champ) for blue picks − Σ w(champ) for red picks
```

- L2 logistic regression (Newton–Raphson, NumPy only) on champion picks + team ratings + blue-side intercept
- λ = 5 chosen by series-grouped 5-fold CV → CV log loss **0.6279**, accuracy **64.3%**
- Temporal hold-out on unseen 2026 H2 games (912 games): accuracy **61.6%** (baseline 57.8%), log loss
  **0.6450** (baseline 0.6810), Brier **0.2275**; calibration table shown in the app
- Live in the browser: probability bar + per-pick deltas + best-pick advisor (`src/core/winprob.js`)

More: [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md)

## Quick start

No build step, no npm dependencies.

```bash
# run locally (any static server works)
python3 -m http.server 8080        # → http://localhost:8080

# tests (Node 22+)
node --test tests/*.test.mjs       # 30 tests: rules, analysis, model, data, UI smoke

# rebuild data + model from scratch
python3 scripts/fetch_leaguepedia.py
python3 scripts/fetch_assets.py
python3 scripts/build_dataset.py
python3 scripts/train_model.py
```

Open the repo in **WebStorm** (`.idea/` is committed) and use the ready run configurations
**npm test (30 tests)** and **Serve app (localhost:8080)**.

## Project structure

```
index.html, styles.css          static shell (GitHub Pages)
src/
  app.js                        boot, hash routing (#scout / #draft / #model), state, localStorage
  core/
    rules.js                    draft order, Fearless state machine, series Bo3/Bo5
    analysis.js                 opponent profile, champion splits, Fearless shift
    insights.js                 evidence-first insight cards + counter plan
    winprob.js                  logistic model inference, pick impact
  ui/
    scout.js, draft.js, model.js   the three views (delegated events, focus-preserving render)
    dom.js, charts.js              icons, pills, bar rows, probability bar
  data/
    games.json champions.json teams.json tournaments.json meta.json model.json
tests/                          node:test suites (30 tests)
scripts/                        data fetch, dataset build, model training (Python + NumPy)
docs/                           METHODOLOGY · DATASET_CARD · TOOLING · AI_WORKFLOW_STORY · screenshots
.idea/, .junie/                 JetBrains WebStorm project + Junie guidelines
.github/workflows/              Tests CI + JetBrains Qodana workflow
```

## JetBrains tooling

- `.idea/` — WebStorm project configuration: module, code style, Node.js library mapping, and run
  configurations for **npm test (30 tests)** and **Serve app (localhost:8080)**.
- `.junie/guidelines.md` — guidelines for JetBrains Junie: commands, conventions, evidence rules.
- `.github/workflows/qodana_code_quality.yml` — JetBrains Qodana Scan workflow (enable with the
  `QODANA_TOKEN` secret).

Details: [`docs/TOOLING.md`](docs/TOOLING.md) · AI workflow case study: [`docs/AI_WORKFLOW_STORY.md`](docs/AI_WORKFLOW_STORY.md)

## License & attribution

MIT (`LICENSE`). Data: Leaguepedia community data via the Cargo API · Champion assets: Riot Data Dragon ·
Positions: Meraki Analytics. Not affiliated with Riot Games, Cloud9 or JetBrains.
