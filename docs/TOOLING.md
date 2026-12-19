# JetBrains tooling

SkyDraft is built to live inside a JetBrains workflow. This page lists exactly what is in the repo
and what each piece does.

## In the repository

| Where | What it is | What it does |
|---|---|---|
| `.idea/` | WebStorm / IntelliJ project configuration | Project module, VCS mapping, JS code style, Node.js library mapping and two run configurations: **npm test (30 tests)** and **Serve app (localhost:8080)**. Opening the repo in WebStorm picks these up automatically (Open → select the `skydraft` folder). |
| `.junie/guidelines.md` | JetBrains Junie project guidelines | Tells Junie (or any coding agent) how to run tests, the data pipeline commands, and the code conventions to preserve (pure core modules, sample sizes on every claim, no runtime dependencies). |
| `.github/workflows/qodana_code_quality.yml` | JetBrains Qodana CI workflow | Runs JetBrains Qodana Scan (`JetBrains/qodana-action`, JS linter) on pushes and pull requests, uploading/annotating code-quality results in GitHub. Needs the `QODANA_TOKEN` repository secret for Qodana Cloud; without the secret the workflow is skipped by GitHub (the setup is ready to switch on). |
| `package.json` scripts | Runner commands used by the IDE run configurations | `npm test` → `node --test tests/*.test.mjs`; `npm start` → `python3 -m http.server 8080`; `npm run data` → rebuild dataset + model. |

### WebStorm setup

1. `File → Open…` → the repository folder.
2. Choose the Node.js interpreter (Node 22+).
3. Run **npm test (30 tests)** from the run-configuration dropdown, or right-click any test file.
4. Run **Serve app (localhost:8080)** and open `http://localhost:8080`.

## How the project was built

SkyDraft's code, data pipeline, model training, tests and documentation were produced with an AI coding
assistant (see [`AI_WORKFLOW_STORY.md`](AI_WORKFLOW_STORY.md)) through a reproducible CLI workflow:

- Node 22 + `node --test` for the 30-test suite (no npm dependencies; zero build step).
- Python 3 + NumPy for the data pipeline and logistic-regression training (`scripts/`).
- JetBrains project files (`.idea/`, `.junie/`) and the Qodana workflow are committed as supporting
  evidence so the project opens and runs inside JetBrains IDEs without setup.

*Nothing in this repository depends on a JetBrains license at runtime; the JetBrains files are
development-time configuration and CI. No claim is made that the code was typed by hand in an IDE.*
