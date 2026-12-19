# AI-Powered Workflow Story — how SkyDraft was built

*Bonus entry: Best AI-Powered Workflow Story — short case study (Category 2 project: SkyDraft).*

## The short version

SkyDraft — a scouting, Fearless Draft and live win-probability tool built on 4,936 real 2025–2026 pro
drafts — was designed, implemented, tested and documented end-to-end by an **AI coding assistant working
in a command-line workspace**, with no human writing code by hand. The work was split the way a strong
pair-programming loop is: the AI wrote and ran the data pipeline, trained the model, wrote the app and
the tests; every risky step was checked by an automated test or a data assertion before the next step.

## The loop that built it

1. **Read the rules, then look at the data.** Before writing any UI, the agent pulled the hackathon's
   Category 2 blueprints (draft-tendency analysis, Fearless Draft Game 3–5 scenarios, live win-rate
   impact), then fetched Leaguepedia's `ScoreboardGames` table through its Cargo API — pacing requests
   (3 s, retry with backoff) after hitting the API's rate limit on the first probe.
2. **Turn a raw dump into a dataset with checks.** 7,856 raw games → filter to 4,936 tier-1 games
   (academy/qualifier events excluded), map 164 champions to Riot Data Dragon ids, and verify the rule
   the whole app depends on: across **49,360 picks in 1,959 series there are 0 repeated champions**,
   confirming global Fearless Draft. That assertion is now part of `scripts/build_dataset.py`.
3. **Model, then validate before trusting it.** A NumPy-only Newton–Raphson logistic regression
   (champion weights + team ratings + blue-side intercept) with λ chosen by series-grouped 5-fold CV.
   A temporal hold-out on games the model never saw (2026 H2: 912 games) confirms it beats the base
   rate — 61.6% vs 57.8% accuracy, log loss 0.645 vs 0.681 — and the calibration table is shown in the app
   instead of hidden.
4. **Build the product around the evidence.** Pure logic in `src/core/` (draft rules, Fearless state
   machine, analysis, insights, win-probability inference) and a zero-dependency UI in `src/ui/` with
   three views: Scout, Draft Room, Model & Data.
5. **Write tests first where it matters, then make the UI testable.** 30 Node tests cover the 20-step
   draft order, global vs per-team Fearless, series transitions, analysis sums on synthetic fixtures and
   real data, model math, dataset integrity, and UI smoke tests that render every view against the real
   dataset and click through an entire 20-step draft and series transition with a minimal fake DOM.
   The smoke tests caught a real bug (a missing `data` field in the Draft Room context) before deploy.
6. **Document the seams.** Methodology, dataset card, tooling and the Junie guidelines were written so
   the next person or agent can rebuild the data and model from scratch.

## What the AI did well — and where the guardrails were

- **Speed with checks:** the whole project (data pipeline, model, 3-view app, 30 tests, docs) came
  together in one session. The guardrail was that every generated artifact had a verifier: a test, a data
  assertion, or a printed metric — not just "looks right".
- **Honest numbers:** the agent insisted on sample sizes in every sentence, labelled splits as historical
  rather than causal, and kept the model's limits visible on the Model & Data page.
- **Reproducibility from the start:** fetch → build → train → test are four commands in `scripts/` and
  `package.json`; re-running the pipeline reproduced the committed JSON byte-for-byte.

## JetBrains tooling in the workflow

- The repository ships a ready **WebStorm** project (`.idea/` with run configurations for the test suite
  and the local server, JS code style and Node.js library mapping) so the project opens and runs in a
  JetBrains IDE with zero setup.
- **`.junie/guidelines.md`** encodes the project conventions for JetBrains Junie (commands, core purity,
  evidence rules, data indices) so the agent can keep working inside JetBrains tooling.
- **Qodana** (`JetBrains/qodana-action`) is configured to scan the code on every push once the
  `QODANA_TOKEN` secret is set.
