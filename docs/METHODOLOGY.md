# SkyDraft — Methodology

*Cloud9 x JetBrains: Sky's The Limit Hackathon 2026 · Category 2 (LoL): Macro Scouting & Draft Management System*

## 1. The problem

A League of Legends coach preparing for a best-of series does three things under time pressure:

1. **Scout the opponent** — what do they pick, what do they ban, what do they fall back to in Game 3 when
   Fearless Draft has removed every champion picked earlier in the series?
2. **Run the draft** — track 20 picks and bans per game across up to five games, remembering which
   champions are locked for the rest of the series.
3. **Weigh the draft live** — does this pick actually make us more likely to win, and how much?

Spreadsheets do none of these well: they do not know Fearless rules, they do not carry sample sizes,
and they cannot turn 4,936 drafts into a sentence a coach can act on. SkyDraft is one browser page that
does all three from real 2025–2026 tier-1 pro draft data.

## 2. Approach

SkyDraft is a zero-dependency static web app (ES modules) with three views backed by one dataset and
one model:

| View | Question it answers | Engine |
|---|---|---|
| **Scout** | "What does this opponent do, and how do we punish it?" | `src/core/analysis.js`, `src/core/insights.js` |
| **Draft Room** | "Where are we in the series, what is locked, what should we pick?" | `src/core/rules.js`, `src/core/winprob.js` |
| **Model & Data** | "Where do the numbers come from and how good are they?" | scripts + `src/data/model.json` |

Everything is computed in the browser from static JSON: no server, no API keys, no runtime network calls
except champion portraits from Riot's Data Dragon CDN.

## 3. Data

- **Source:** [Leaguepedia](https://lol.fandom.com/wiki/Special:CargoTables/ScoreboardGames) `ScoreboardGames`
  table via the MediaWiki Cargo API (`scripts/fetch_leaguepedia.py`, paced 3 s with retry/backoff).
- **Scope:** tier-1 games from 2025-01-12 to 2026-11-14 — LCK, LPL, LEC, LCS, LTA, LCP, Worlds, MSI,
  First Stand and the Esports World Cup. Academy, Challenger, qualifier, promotion and wildcard events are
  excluded by name (e.g. `LCK CL`, `LCK AS`, `Qualifier`, `Promotion`).
- **Result:** **4,936 games · 1,959 series (1,671 multi-game) · 73 tournaments · 78 teams · 164 champions ·
  35 patches** (25.04 → 26.20). Per-league games: LPL 1,504 · LCK 1,057 · LEC 691 · LCP 504 ·
  international 497 · LTA 423 · LCS 260.
- **Fields used:** teams (Team 1 = blue side / Team 2 = red side), winner, patch, date, game length,
  `Team1Picks`/`Team2Picks` (in pick order), `Team1Bans`/`Team2Bans` (in ban order), `MatchId` and
  `GameId` (the trailing number in `GameId` is the game number inside the series).
- **Champion metadata:** Riot Data Dragon 16.24.1 (names, ids, portraits, class tags) and Meraki
  Analytics (positions). Two champions released after the Meraki snapshot (`Locke`, `Zaahen`) have
  positions inferred from pro co-picks (Locke mid in 71/188 games; Zaahen top/jungle at 83/267 each).
- **Data check inside the pipeline (`scripts/build_dataset.py`):** every pick is checked against
  earlier games of the same series. Across **49,360 picks in 1,959 series there are 0 repeats** —
  confirming all included leagues played **global Fearless Draft** (a champion picked in an earlier game
  cannot be picked again by either team). The blue side won **53.87%** of games, which the win-probability
  model captures in its intercept.

See [`DATASET_CARD.md`](DATASET_CARD.md) for the full field dictionary and limits.

## 4. Draft rules engine (`src/core/rules.js`)

- **Draft order** (standard pro sequence, 20 steps): 6 first-phase bans alternating from blue →
  picks `B, R, R, B, B, R` → second-phase bans `R, B, R, B` → picks `R, B, B, R`.
- **Rule sets:**
  - `global` **Fearless** (default; the rule verified in the data): every champion picked in an earlier
    game of the series is locked for both teams.
  - `perTeam` **Fearless**: a team cannot re-pick its own earlier picks; the opponent may still pick them.
  - `none`: standard draft.
- **Series state machine:** `createSeries → applyChampion ×20 → finishGame(winner) → next game with locks`.
  Bo3/Bo5, series ends at 2/3 wins; `restartCurrentGame` clears only the in-progress game; the whole series
  is serialised to `localStorage` so a coach can close the tab mid-series.
- **Input validation:** a champion cannot be used twice in one game, and locked champions are rejected
  with an explicit reason (shown as `Locked`, `Picked`, `Banned` badges on the picker cards).

## 5. Scouting analytics (`src/core/analysis.js`)

For a chosen opponent and scope (league, season, their side, game number in series) SkyDraft computes
from raw games in that team's perspective:

- **Pick share** = games in which the team picked champion *c* ÷ sample games; **win rate with** =
  wins when picking *c* ÷ picks of *c*.
- **First-pick share** = games where *c* was the team's first pick ÷ sample games.
- **Ban share / presence** = games where *c* was banned (or picked or banned) ÷ sample games; ban order
  is kept so phase-1 bans and the first ban can be counted separately.
- **Champion split** (`championSplit`): team record when it picked *c*, when the opponent picked it,
  when it was banned, and when it was on the board but not picked by the team.
- **Fearless shift** (`fearlessShift`): Game 1 vs Game 3+ win rate, top picks per game number, champions
  first seen in Game 3+ (`fallbacksInG3`), and concentration of the top-5 picks in Game 1 vs Game 3+.
  It uses league/season scope so the comparison is not skewed by the side/game-number filters.
- **Insight cards and counter-plan** (`src/core/insights.js`) are generated only from these numbers, and
  every card prints its evidence (n/N, win–loss, %). Splits are labelled historical, not causal.

## 6. Win-probability model (`scripts/train_model.py`, `src/core/winprob.js`)

**Model**

```
logit P(blue wins) = b0 + rating(blue) − rating(red)
                     + Σ w(c) over blue's picks − Σ w(c) over red's picks
```

- **Features:** one weight per champion (164) + one rating per team (78) + blue-side intercept.
  `rating(team)` is a Bradley–Terry-style strength term; the champion weight is how much a champion's
  presence on your side of the draft shifts the logit.
- **Training:** L2-regularised logistic regression fitted by Newton–Raphson (IRLS) on all 4,936 games.
  The intercept is not penalised.
- **Choosing λ:** grouped 5-fold cross-validation, folds split by **series** (a series never appears in
  both train and validation). λ grid 1 → 160; **λ = 5** minimises CV log loss (0.6279, accuracy 64.3%).
- **Temporal hold-out:** train on 2025-01-12 → 2026-06-30 (4,024 games), test on 2026-07-01 → 2026-11-14
  (912 games):

  | Metric | Model | Baseline (blue base rate) |
  |---|---|---|
  | Accuracy | **61.6%** | 57.8% |
  | Log loss | **0.6450** | 0.6810 |
  | Brier | **0.2275** | — |

  Calibration on the hold-out (predicted → actual blue win rate): 0–20%: 16.5% → 18.5% (n=27) ·
  20–40%: 31.7% → 40.3% (n=196) · 40–60%: 50.6% → 57.0% (n=323) · 60–80%: 69.0% → 68.1% (n=295) ·
  80–100%: 84.5% → 81.7% (n=71). The model is slightly under-confident in the middle bins; the top bin is
  close.
- **Inference in the browser:** `blueWinProbability(model, state)` applies the formula to the picks made
  so far. `pickImpact(...)` gives the probability change (percentage points) of a candidate pick for the
  side on the clock; the Advisor shows the best 4 candidates by that measure, with the opponent's own
  pick/ban frequency attached when available.

**What the weights say (full-data model):** strongest pick effects — Swain +0.563, Kled +0.464,
Lux +0.358, Poppy +0.329, Lillia +0.314; weakest — Urgot −0.437, Jhin −0.401, Smolder −0.395,
Mel −0.378, Brand −0.349. Team ratings: Gen.G +1.66, Hanwha Life +1.23, T1 +1.18, Bilibili Gaming +1.06,
Top Esports +0.82, Anyone's Legend +0.82, Karmine Corp +0.77, Dplus Kia +0.70, G2 +0.69, KT +0.60
(Cloud9 +0.57). Read champion weights with presence share: the L2 penalty shrinks small-sample champions
toward zero.

**Limitations (also shown in the app):**

- Not causal — champion weights mix pick strength with team quality and meta.
- Remaining (unpicked) draft slots are held at zero, so mid-draft the bar reflects what has happened so
  far plus team ratings; it is not a full look-ahead.
- No champion-pair synergy, matchup, player or side-selection terms.
- Pooled over 35 patches; the temporal hold-out shows it still beats the baseline on unseen 2026 H2 games.
- Small samples are noisy; the UI always prints n/N and flags samples under 3 games as neutral.

## 7. How it answers the judges' category questions

- **"What pick/ban tendencies repeat most often for this opponent?"** → Scout cards (top pick, first-pick
  tell, ban map) with evidence chips, plus the sortable champion pool table and pick/ban bar boards.
- **"How does the opponent's draft strategy shift in a Fearless Draft Game 3, 4, or 5?"** → the Fearless
  Shift panel: Game 1 vs Game 3+ win rates, Game 1 go-tos vs Game 3+ answers, fallbacks first seen in
  Game 3+, and top-5 concentration; the Draft Room locks the pool automatically when a game is recorded.
- **"How to win" insights** → Counter Plan panel (ban the first-pick tell, don't leave the top pick on
  the board, predict their ban, Game 2+ replacement pick) with sample sizes.
- **Live draft win-rate impact** → probability bar with per-pick deltas (history list) and pick impact
  in the Advisor and on candidate cards.

## 8. Verification

- `node --test tests/*.test.mjs` runs **30 tests**: 11 rules/series tests, 9 analysis/insight/model-math
  tests (synthetic fixtures + real-data sums), 5 data-integrity tests (4,936 games, 164 champions, zero
  Fearless repeats, model alignment), 5 UI smoke tests that render all three views against the real
  dataset and click through a complete 20-step draft and series transition.
- `scripts/build_dataset.py` re-checks the Fearless rule on every build and aborts if any champion name
  is missing from Data Dragon.
- GitHub Actions runs the suite on every push (`.github/workflows/test.yml`).

## 9. Reproducibility

```
python3 scripts/fetch_leaguepedia.py   # Cargo API → data/raw/lol_raw.jsonl
python3 scripts/fetch_assets.py        # Data Dragon + Meraki → data/raw/
python3 scripts/build_dataset.py       # → src/data/{games,champions,teams,tournaments,meta}.json
python3 scripts/train_model.py         # → src/data/model.json
node --test tests/*.test.mjs           # 30 tests
```

Everything is deterministic given the raw files; training runs in a few seconds with NumPy only.

## 10. What comes next

- GRID telemetry for player-level and spatial tendencies (optional data for this category) and automatic
  patch-window filtering of the model.
- Pairwise champion synergy and matchup terms, and a "draft state" model trained on partial drafts
  rather than final picks only.
- Saved scouting reports (PDF/share links) and a booth-friendly read-only live view.
