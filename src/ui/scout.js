/** Scout view — opponent draft tendency analysis. */
import { computeProfile, fearlessShift, listTeamsWithCounts } from '../core/analysis.js';
import { buildInsights, buildCounterPlan } from '../core/insights.js';
import {
  esc, pct, posLabel, champIcon, winRateClass, optionsHtml, rerenderPreservingFocus, POSITIONS,
} from './dom.js';
import { barRow, gameNoColumns } from './charts.js';

const SORTS = [
  ['picks', 'Most picked'],
  ['winRate', 'Win rate with'],
  ['presence', 'Presence (pick + ban)'],
  ['firstPicks', 'First-pick count'],
  ['bans', 'Most banned'],
  ['g3', 'Game 3+ picks'],
];

function championTable(profile, scout, ctx) {
  const { champions } = ctx.data;
  const q = scout.query.trim().toLowerCase();
  const sorters = {
    picks: (a, b) => b.picks - a.picks || b.presenceCount - a.presenceCount || a.champ - b.champ,
    winRate: (a, b) => (b.picks >= 3 ? 1 : 0) - (a.picks >= 3 ? 1 : 0) || b.winRate - a.winRate || b.picks - a.picks,
    presence: (a, b) => b.presenceCount - a.presenceCount || b.picks - a.picks || a.champ - b.champ,
    firstPicks: (a, b) => b.firstPicks - a.firstPicks || b.picks - a.picks || a.champ - b.champ,
    bans: (a, b) => b.banCount - a.banCount || b.picks - a.picks || a.champ - b.champ,
    g3: (a, b) => b.byGameNo['3+'].picks - a.byGameNo['3+'].picks || b.picks - a.picks || a.champ - b.champ,
  };
  let rows = profile.champions.filter((c) => {
    const ch = champions[c.champ];
    if (q && !ch.name.toLowerCase().includes(q)) return false;
    if (scout.pos !== 'ALL' && !(ch.positions || []).includes(scout.pos)) return false;
    return true;
  });
  rows = rows.slice().sort(sorters[scout.sort] || sorters.picks);
  const shown = rows.slice(0, 30);
  if (!shown.length) return `<p class="empty-note">No champion matches this search in the current scope.</p>`;
  const body = shown
    .map((c) => {
      const ch = champions[c.champ];
      const g3 = c.byGameNo['3+'];
      return `
      <tr>
        <td class="td-champ">${champIcon(ch, ctx.cdn, 30)}<span class="td-champ-text"><strong>${esc(ch.name)}</strong><small>${esc(posLabel(ch.positions))}</small></span></td>
        <td class="num">${c.picks}<small>${pct(c.share)}</small></td>
        <td class="num">${c.wins}–${c.picks - c.wins}</td>
        <td class="num"><span class="pill ${winRateClass(c.winRate, c.picks)}">${c.picks ? pct(c.winRate) : '—'}</span></td>
        <td class="num">${c.firstPicks}<small>${pct(c.firstPickShare)}</small></td>
        <td class="num">${c.banCount}<small>${pct(c.banShare)}</small></td>
        <td class="num">${pct(c.presenceShare)}</td>
        <td class="num">${g3.picks}<small>${g3.picks ? pct(g3.winRate) + ' WR' : ''}</small></td>
      </tr>`;
    })
    .join('');
  return `
    <div class="table-wrap">
      <table class="pool-table">
        <thead>
          <tr><th>Champion</th><th class="num">Picks</th><th class="num">W–L</th><th class="num">Win%</th><th class="num">First pick</th><th class="num">Bans</th><th class="num">Presence</th><th class="num">Game 3+</th></tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <p class="table-foot">Showing ${shown.length} of ${rows.length} champions in scope · W–L and win% are with the opponent picking the champion.</p>`;
}

export function renderScout(root, ctx) {
  const { state, data } = ctx;
  const scout = state.scout;
  const { games, champions, teams, tournaments } = data;
  const teamName = teams[scout.opponentIdx] || 'Opponent';

  const teamOptions = listTeamsWithCounts(games, teams).map((t) => [t.idx, `${t.name} · ${t.games} games`]);
  const filters = { league: scout.league, season: scout.season, side: scout.side, gameNo: scout.gameNo };
  const profile = computeProfile(games, scout.opponentIdx, filters, tournaments);
  const shift = fearlessShift(games, scout.opponentIdx, { league: scout.league, season: scout.season }, tournaments);
  const nameOfChampion = (i) => champions[i]?.name ?? '?';
  const cards = buildInsights(profile, shift, { nameOfChampion });
  const plan = buildCounterPlan(profile, shift, { nameOfChampion });
  const { sample } = profile;

  const topPicks = profile.picks.slice(0, 10);
  const topBans = profile.bans.slice(0, 8);
  const maxPickShare = Math.max(0.01, ...topPicks.map((p) => p.share));
  const maxBanShare = Math.max(0.01, ...topBans.map((b) => b.banShare));

  const insightHtml = cards.length
    ? cards
        .map(
          (c) => `
      <article class="insight-card tone-${c.tone}">
        <p class="kicker">${esc(c.kicker)}</p>
        <h3>${esc(c.title)}</h3>
        <p class="insight-body">${esc(c.body)}</p>
        <div class="evidence-row">${c.evidence.map((e) => `<span class="evidence">${esc(e)}</span>`).join('')}</div>
      </article>`
        )
        .join('')
    : `<article class="insight-card"><p class="kicker">NO SAMPLE</p><h3>No games match these filters</h3><p class="insight-body">Widen the scope (league, season, side or game number) to see tendencies.</p></article>`;

  const pickBars = topPicks
    .map((p) =>
      barRow(
        {
          champ: champions[p.champ],
          ratio: p.share / maxPickShare,
          valueText: `${pct(p.share)} · ${p.picks}/${sample.games}`,
          metaText: `${p.wins}–${p.picks - p.wins} · ${p.firstPicks} first`,
          pillText: p.picks ? pct(p.winRate) : '—',
          pillClass: winRateClass(p.winRate, p.picks),
        },
        ctx.cdn,
        champIcon
      )
    )
    .join('');

  const banBars = topBans
    .map((b) =>
      barRow(
        {
          champ: champions[b.champ],
          ratio: b.banShare / maxBanShare,
          valueText: `${pct(b.banShare)} · ${b.banCount}/${sample.games}`,
          metaText: `${b.phase1Bans} phase 1 · ${b.firstBans} first ban`,
          pillText: `${b.banCount} bans`,
          pillClass: 'pill-neutral',
        },
        ctx.cdn,
        champIcon
      )
    )
    .join('');

  const g1Cols = shift.g1Top
    .slice(0, 5)
    .map(
      (x) => `<li>${champIcon(champions[x.champ], ctx.cdn, 28)}<span class="mini-name">${esc(nameOfChampion(x.champ))}</span><span class="mini-val">${x.count}<small>${x.games ? pct(x.share) : ''}</small></span></li>`
    )
    .join('');
  const g3Cols = shift.g3Top
    .slice(0, 5)
    .map(
      (x) => `<li>${champIcon(champions[x.champ], ctx.cdn, 28)}<span class="mini-name">${esc(nameOfChampion(x.champ))}</span><span class="mini-val">${x.count}<small>${x.games ? pct(x.share) : ''}</small></span></li>`
    )
    .join('');

  const planHtml = plan.length
    ? plan.map((p) => `<li><span class="plan-label">${esc(p.label)}</span><span>${esc(p.text)}</span></li>`).join('')
    : `<li class="empty-note">No counter plan available for this scope.</li>`;

  const html = `
    <div class="view-head">
      <div class="view-title">
        <p class="kicker">OPPONENT SCOUT</p>
        <h1>How <span class="grad">${esc(teamName)}</span> draft — and how to punish it</h1>
        <p class="lede">Tier-1 2025–2026 pro draft data (${data.meta.games.toLocaleString()} games, ${data.meta.series.toLocaleString()} Fearless series). Every claim carries its sample size.</p>
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" data-action="open-draft">Open in Draft Room →</button>
      </div>
    </div>

    <div class="filter-bar panel">
      <label class="field field-wide"><span>Opponent</span>
        <select id="scout-team" data-field="team">${optionsHtml(teamOptions, scout.opponentIdx)}</select>
      </label>
      <label class="field"><span>League</span>
        <select id="scout-league" data-field="league">${optionsHtml([['ALL', 'All leagues'], ['LCK', 'LCK'], ['LPL', 'LPL'], ['LEC', 'LEC'], ['LCS', 'LCS'], ['LTA', 'LTA'], ['LCP', 'LCP'], ['INT', 'International']], scout.league)}</select>
      </label>
      <label class="field"><span>Season</span>
        <select id="scout-season" data-field="season">${optionsHtml([['ALL', 'All seasons'], ['2026', '2026'], ['2025', '2025']], scout.season)}</select>
      </label>
      <label class="field"><span>Their side</span>
        <select id="scout-side" data-field="side">${optionsHtml([['ALL', 'Both sides'], ['blue', 'Blue side'], ['red', 'Red side']], scout.side)}</select>
      </label>
      <label class="field"><span>Game in series</span>
        <select id="scout-gameNo" data-field="gameNo">${optionsHtml([['ALL', 'All games'], ['1', 'Game 1'], ['2', 'Game 2'], ['3+', 'Game 3+']], scout.gameNo)}</select>
      </label>
    </div>

    <div class="sample-strip">
      <span class="sample-chip"><strong>${sample.games}</strong> games</span>
      <span class="sample-chip"><strong>${sample.series}</strong> series</span>
      <span class="sample-chip"><strong>${sample.wins}–${sample.losses}</strong> · ${pct(sample.winRate)} win rate</span>
      <span class="sample-chip">blue ${sample.blue.games} · red ${sample.red.games}</span>
      <span class="sample-chip muted">${sample.dateRange ? `${esc(sample.dateRange[0])} → ${esc(sample.dateRange[1])}` : 'no games'}</span>
    </div>

    <div class="insight-grid">${insightHtml}</div>

    <div class="scout-grid">
      <section class="panel">
        <header class="panel-head"><div><p class="kicker">PICK PRIORITY</p><h2>What they pick when it is their turn</h2></div><span class="panel-note">top 10 by picks</span></header>
        <ul class="bar-list">${pickBars || '<li class="empty-note">No picks in scope.</li>'}</ul>
      </section>

      <section class="panel">
        <header class="panel-head"><div><p class="kicker">BAN MAP</p><h2>What they take off the board</h2></div><span class="panel-note">top 8 by bans</span></header>
        <ul class="bar-list">${banBars || '<li class="empty-note">No bans in scope.</li>'}</ul>
      </section>

      <section class="panel shift-panel">
        <header class="panel-head"><div><p class="kicker">FEARLESS SHIFT</p><h2>Game 1 vs Game 3+</h2></div><span class="panel-note">${shift.seriesPlayed} series</span></header>
        ${gameNoColumns(profile.gameNos)}
        <div class="shift-columns">
          <div>
            <p class="mini-head">Game 1 go-tos <small>${shift.g1.games} games</small></p>
            <ul class="mini-list">${g1Cols || '<li class="empty-note">—</li>'}</ul>
          </div>
          <div>
            <p class="mini-head">Game 3+ answers <small>${shift.g3.games} games</small></p>
            <ul class="mini-list">${g3Cols || '<li class="empty-note">—</li>'}</ul>
          </div>
        </div>
        <p class="panel-foot">Fearless removes every champion picked in an earlier game of the series. Verified in this dataset: <strong>${data.meta.fearlessCheck.repeatAnyTeam} repeats in ${data.meta.fearlessCheck.totalPicks.toLocaleString()} picks</strong> across ${data.meta.series.toLocaleString()} series.</p>
      </section>

      <section class="panel">
        <header class="panel-head"><div><p class="kicker">COUNTER PLAN</p><h2>How Cloud9 should play the draft</h2></div></header>
        <ul class="plan-list">${planHtml}</ul>
        <p class="panel-foot">Tendency splits are historical, not causal — check the evidence chip on each card (sample sizes are shown everywhere).</p>
      </section>
    </div>

    <section class="panel table-panel">
      <header class="panel-head">
        <div><p class="kicker">CHAMPION POOL</p><h2>Every champion in scope</h2></div>
        <div class="table-tools">
          <input id="scout-query" class="input" type="search" placeholder="Search champion…" value="${esc(scout.query)}" autocomplete="off">
          <select id="scout-sort" class="input input-select" data-field="sort">${optionsHtml(SORTS, scout.sort)}</select>
        </div>
      </header>
      <div class="chip-row" role="group" aria-label="Filter by position">
        <button class="chip ${scout.pos === 'ALL' ? 'active' : ''}" data-pos="ALL">All</button>
        ${POSITIONS.map((p) => `<button class="chip ${scout.pos === p ? 'active' : ''}" data-pos="${p}">${esc(posLabel([p]))}</button>`).join('')}
      </div>
      ${championTable(profile, scout, ctx)}
    </section>
  `;
  rerenderPreservingFocus(root, html);
}

export function bindScout(root, ctx) {
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (!t.dataset) return;
    if (t.dataset.field === 'team') {
      ctx.state.scout.opponentIdx = Number(t.value);
      ctx.save();
      ctx.render();
    } else if (t.dataset.field && ['league', 'season', 'side', 'gameNo'].includes(t.dataset.field)) {
      ctx.state.scout[t.dataset.field] = t.value;
      ctx.save();
      ctx.render();
    } else if (t.dataset.field === 'sort') {
      ctx.state.scout.sort = t.value;
      ctx.save();
      ctx.render();
    }
  });
  root.addEventListener('input', (e) => {
    if (e.target.id === 'scout-query') {
      ctx.state.scout.query = e.target.value;
      ctx.render();
    }
  });
  root.addEventListener('click', (e) => {
    const posBtn = e.target.closest('[data-pos]');
    if (posBtn) {
      ctx.state.scout.pos = posBtn.dataset.pos;
      ctx.save();
      ctx.render();
      return;
    }
    const open = e.target.closest('[data-action="open-draft"]');
    if (open) ctx.openDraft(ctx.state.scout.opponentIdx);
  });
}
