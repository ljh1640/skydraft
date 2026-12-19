/** Model & Data view — provenance, validation, calibration and methodology. */
import { esc, pct, champIcon } from './dom.js';

export function renderModel(root, ctx) {
  const { data } = ctx;
  const { meta, model, champions, teams } = data;
  const th = model.temporalHoldout;
  const cvRows = Object.entries(model.cv5GroupedBySeries)
    .map(
      ([lam, m]) => `<tr class="${Number(lam) === model.lambda ? 'row-best' : ''}"><td class="num">${esc(lam)}</td><td class="num">${m.logLoss.toFixed(4)}</td><td class="num">${pct(m.accuracy, 1)}</td>${Number(lam) === model.lambda ? '<td><span class="pill pill-good">chosen</span></td>' : '<td></td>'}</tr>`
    )
    .join('');
  const calibRows = model.calibration
    .map(
      (b) => `<tr><td>${esc(b.bin)}</td><td class="num">${b.n}</td><td class="num">${pct(b.predicted, 1)}</td><td class="num">${pct(b.actual, 1)}</td><td class="cal-cell"><span class="cal-track"><span class="cal-pred" style="width:${Math.round(b.predicted * 100)}%"></span><span class="cal-actual" style="left:${Math.round(b.actual * 100)}%"></span></span></td></tr>`
    )
    .join('');
  const topPicks = model.topPicks
    .slice(0, 10)
    .map((p) => {
      const idx = champions.findIndex((c) => c.name === p.champion);
      const picks = ctx.data.games.reduce((n, g) => n + g.x.filter((c) => c === idx).length + g.y.filter((c) => c === idx).length, 0);
      return `<li>${champIcon(champions[idx], ctx.cdn, 28)}<span class="mini-name">${esc(p.champion)}</span><span class="mini-val">${p.weight >= 0 ? '+' : '−'}${Math.abs(p.weight).toFixed(3)}<small>${picks} picks</small></span></li>`;
    })
    .join('');
  const bottomPicks = model.bottomPicks
    .slice(0, 5)
    .map((p) => {
      const idx = champions.findIndex((c) => c.name === p.champion);
      return `<li>${champIcon(champions[idx], ctx.cdn, 28)}<span class="mini-name">${esc(p.champion)}</span><span class="mini-val">${p.weight >= 0 ? '+' : '−'}${Math.abs(p.weight).toFixed(3)}</span></li>`;
    })
    .join('');
  const topTeams = model.topTeams
    .slice(0, 8)
    .map((t) => `<li><span class="mini-name">${esc(t.team)}</span><span class="mini-val">${t.rating >= 0 ? '+' : '−'}${Math.abs(t.rating).toFixed(2)}</span></li>`)
    .join('');

  const html = `
    <div class="view-head">
      <div class="view-title">
        <p class="kicker">MODEL &amp; DATA</p>
        <h1>Real pro drafts, <span class="grad">open method</span></h1>
        <p class="lede">Where the numbers come from, how the win-probability model is trained and validated, and what it cannot do.</p>
      </div>
      <div class="btn-row">
        <a class="btn" href="docs/METHODOLOGY.md" target="_blank" rel="noopener">Methodology write-up ↗</a>
        <a class="btn" href="https://github.com/ljh1640/skydraft" target="_blank" rel="noopener">GitHub ↗</a>
      </div>
    </div>

    <div class="stat-grid">
      <div class="stat-card"><strong>${meta.games.toLocaleString()}</strong><span>tier-1 games</span></div>
      <div class="stat-card"><strong>${meta.series.toLocaleString()}</strong><span>series (${meta.multiGameSeries.toLocaleString()} multi-game)</span></div>
      <div class="stat-card"><strong>${meta.tournaments}</strong><span>tournaments</span></div>
      <div class="stat-card"><strong>${meta.teams}</strong><span>teams</span></div>
      <div class="stat-card"><strong>${meta.championsInData}</strong><span>champions</span></div>
      <div class="stat-card"><strong>${esc(meta.dateRange[0])}<br>→ ${esc(meta.dateRange[1])}</strong><span>date range</span></div>
    </div>

    <div class="model-grid">
      <section class="panel">
        <header class="panel-head"><div><p class="kicker">DATA CARD</p><h2>Where the data is from</h2></div></header>
        <ul class="fact-list">
          <li><span>Source</span><div><a href="${esc(meta.sourceUrl)}" target="_blank" rel="noopener">Leaguepedia — ScoreboardGames</a> via the MediaWiki Cargo API (fields: teams, winner, patch, picks, bans, game length, series game number).</div></li>
          <li><span>Scope</span><div>2025–2026 tier-1 pro play: LCK, LPL, LEC, LCS, LTA, LCP, Worlds, MSI, First Stand, Esports World Cup. Academy / Challenger / qualifier / promotion events excluded.</div></li>
          <li><span>Fetched</span><div>${esc(meta.fetchedAt)} · ${meta.games.toLocaleString()} games, ${meta.fearlessCheck.totalPicks.toLocaleString()} picks and bans, 0 missing drafts.</div></li>
          <li><span>Champion assets</span><div>Riot Data Dragon ${esc(meta.imageCdn.split('/').pop())} (names, ids, portraits). Positions from Meraki Analytics, two 2026 releases inferred from pro co-picks.</div></li>
          <li><span>Blue-side baseline</span><div>${pct(meta.blueSideWinRate, 1)} of these ${meta.games.toLocaleString()} games were won by the blue (Team 1) side.</div></li>
        </ul>
      </section>

      <section class="panel">
        <header class="panel-head"><div><p class="kicker">RULE CHECK</p><h2>Fearless Draft, verified in the data</h2></div></header>
        <div class="big-number-row">
          <div class="big-number"><strong>${meta.fearlessCheck.repeatAnyTeam}</strong><span>repeated picks across series</span></div>
          <div class="big-number"><strong>${meta.fearlessCheck.totalPicks.toLocaleString()}</strong><span>picks checked</span></div>
          <div class="big-number"><strong>${meta.series.toLocaleString()}</strong><span>series checked</span></div>
        </div>
        <p class="panel-foot">${esc(meta.fearlessCheck.note)} The Draft Room's global Fearless rule mirrors this: a champion picked in an earlier game is locked for both teams for the rest of the series.</p>
      </section>

      <section class="panel">
        <header class="panel-head"><div><p class="kicker">MODEL</p><h2>Draft win-probability model</h2></div></header>
        <p class="model-formula"><code>logit P(blue wins) = ${model.intercept.toFixed(3)} + rating(blue) − rating(red) + Σ w(champ) for blue picks − Σ w(champ) for red picks</code></p>
        <p class="panel-foot">${esc(model.type)}. Features: ${esc(model.features)} L2 penalty λ = ${esc(String(model.lambda))}, chosen by grouped 5-fold cross-validation (folds split by series so a game never appears in both train and validation). Trained on ${model.trainedOn.games.toLocaleString()} games / ${model.trainedOn.series.toLocaleString()} series, ${esc(model.trainedOn.dateRange[0])} → ${esc(model.trainedOn.dateRange[1])}.</p>
        <table class="metric-table">
          <thead><tr><th>λ</th><th class="num">CV log loss</th><th class="num">CV accuracy</th><th></th></tr></thead>
          <tbody>${cvRows}</tbody>
        </table>
        <p class="table-foot">Baseline (always predict the blue-side base rate): log loss ${th.baselineLogLoss.toFixed(4)}, accuracy ${pct(th.baselineAccuracy, 1)}.</p>
      </section>

      <section class="panel">
        <header class="panel-head"><div><p class="kicker">VALIDATION</p><h2>Held-out future games</h2></div></header>
        <p class="muted">Train: ${esc(th.trainRange[0])} → ${esc(th.trainRange[1])} (${th.trainGames.toLocaleString()} games). Test: ${esc(th.testRange[0])} → ${esc(th.testRange[1])} (${th.testGames} games) with the chosen λ = ${esc(String(model.lambda))}.</p>
        <table class="metric-table">
          <thead><tr><th>Metric</th><th class="num">Model</th><th class="num">Baseline</th></tr></thead>
          <tbody>
            <tr><td>Accuracy</td><td class="num"><strong>${pct(th.accuracy, 1)}</strong></td><td class="num">${pct(th.baselineAccuracy, 1)}</td></tr>
            <tr><td>Log loss</td><td class="num"><strong>${th.logLoss.toFixed(4)}</strong></td><td class="num">${th.baselineLogLoss.toFixed(4)}</td></tr>
            <tr><td>Brier score</td><td class="num"><strong>${th.brier.toFixed(4)}</strong></td><td class="num">—</td></tr>
            <tr><td>Games scored</td><td class="num">${th.n}</td><td class="num">${th.n}</td></tr>
          </tbody>
        </table>
        <table class="metric-table">
          <thead><tr><th>Calibration bin</th><th class="num">Games</th><th class="num">Predicted</th><th class="num">Actual</th><th>Predicted vs actual</th></tr></thead>
          <tbody>${calibRows}</tbody>
        </table>
        <p class="table-foot">Calibration track shows predicted (bar) against actual (marker) blue win rate per probability bin.</p>
      </section>

      <section class="panel">
        <header class="panel-head"><div><p class="kicker">WHAT THE MODEL VALUES</p><h2>Champion weights (logit points)</h2></div></header>
        <ul class="mini-list two-col">${topPicks}</ul>
        <p class="mini-head">Lowest-weighted picks</p>
        <ul class="mini-list two-col">${bottomPicks}</ul>
        <p class="mini-head">Team ratings (top 8)</p>
        <ul class="mini-list two-col">${topTeams}</ul>
        <p class="panel-foot">A champion's weight is how much its presence on a team's side of the draft shifts the logit. Small-sample champions are shrunk toward zero by the L2 penalty; read weights together with the presence share.</p>
      </section>

      <section class="panel">
        <header class="panel-head"><div><p class="kicker">LIMITATIONS</p><h2>What this model is not</h2></div></header>
        <ul class="bullet-list">
          <li><strong>Not causal.</strong> Champion weights mix pick strength with team quality and meta; the Scout cards label splits as historical, not causal.</li>
          <li><strong>Neutral on unpicked slots.</strong> Mid-draft the remaining picks are held at zero, so the bar reflects only what has happened so far plus team ratings.</li>
          <li><strong>No synergy or matchup terms.</strong> Pairwise champion interactions and player-level effects are not modelled.</li>
          <li><strong>Patch drift.</strong> The model pools 2025–2026 patches; champion weights average over metas. The temporal hold-out shows it still beats the baseline on 2026 H2 games.</li>
          <li><strong>Small samples are noisy.</strong> Every card and advisor line includes its sample size (n / N); anything under 3 games is shown with a neutral marker.</li>
        </ul>
      </section>
    </div>

    <section class="panel">
      <header class="panel-head"><div><p class="kicker">REPRODUCE</p><h2>From raw API to this page</h2></div></header>
      <pre class="code-block"><code>python3 scripts/fetch_leaguepedia.py   # Leaguepedia Cargo API → data/raw/lol_raw.jsonl
python3 scripts/fetch_assets.py        # Data Dragon + Meraki champion metadata → data/raw/
python3 scripts/build_dataset.py       # filter tier-1 → src/data/{games,champions,teams,tournaments,meta}.json
python3 scripts/train_model.py         # L2 logistic regression → src/data/model.json
node --test tests/*.test.mjs           # 30 tests: rules, analysis, model, data integrity, UI smoke</code></pre>
      <p class="panel-foot">Full write-up: <a href="docs/METHODOLOGY.md" target="_blank" rel="noopener">docs/METHODOLOGY.md</a> · Dataset card: <a href="docs/DATASET_CARD.md" target="_blank" rel="noopener">docs/DATASET_CARD.md</a> · Tooling: <a href="docs/TOOLING.md" target="_blank" rel="noopener">docs/TOOLING.md</a></p>
    </section>

    <p class="foot-note">Data: Leaguepedia (lol.fandom.com) community-maintained esports data via the Cargo API · Champion assets: Riot Data Dragon · Not affiliated with Riot Games, Cloud9 or JetBrains. Built for the Cloud9 x JetBrains: Sky's The Limit Hackathon 2026 (Category 2).</p>
  `;
  root.innerHTML = html;
}
