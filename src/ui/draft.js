/** Draft Room — modular Fearless Draft organizer with live win-probability and advisor. */
import {
  DRAFT_SEQUENCE, RULE_SETS, SERIES_FORMATS, currentStep, draftSummary, isDraftComplete, isSeriesOver,
  seriesScore, locksForSeries, applyChampion, undoChampion, finishGame, restartCurrentGame,
  createSeries, unavailableReason, isAvailable, seriesSummaryText,
} from '../core/rules.js';
import { computeProfile, fearlessShift, listTeamsWithCounts } from '../core/analysis.js';
import { blueWinProbability, pickImpact } from '../core/winprob.js';
import {
  esc, pct, posLabel, champIcon, optionsHtml, rerenderPreservingFocus, POSITIONS, deltaClass,
} from './dom.js';
import { probBar } from './charts.js';

export const C9_NAME = 'Cloud9';

export function isSeriesDirty(series) {
  return series.completedGames.length > 0 || series.draft.cursor > 0;
}

export function buildSeriesFromSettings(draftState, teams) {
  const oppName = teams[draftState.opponentIdx] || 'Opponent';
  const blueName = draftState.c9Side === 'blue' ? C9_NAME : oppName;
  const redName = draftState.c9Side === 'blue' ? oppName : C9_NAME;
  return createSeries({ ruleSet: draftState.ruleSet, format: draftState.format, blueName, redName });
}

function deriveContext(ctx) {
  const { state, data } = ctx;
  const d = state.draft;
  const series = d.series;
  const c9Idx = data.teams.indexOf(C9_NAME);
  const oppIdx = d.opponentIdx;
  const c9Side = series.blueName === C9_NAME ? 'blue' : 'red';
  const oppName = c9Side === 'blue' ? series.redName : series.blueName;
  const blueTeamIdx = c9Side === 'blue' ? c9Idx : oppIdx;
  const redTeamIdx = c9Side === 'red' ? c9Idx : oppIdx;
  const locks = locksForSeries(series);
  const summary = draftSummary(series.draft);
  const step = currentStep(series.draft);
  const complete = isDraftComplete(series.draft);
  // opponent scouting profile uses the Scout view's league / season scope
  const profile = computeProfile(data.games, oppIdx, { league: state.scout.league, season: state.scout.season }, data.tournaments);
  const shift = fearlessShift(data.games, oppIdx, { league: state.scout.league, season: state.scout.season }, data.tournaments);
  return { data: ctx.data, d, series, c9Idx, oppIdx, c9Side, oppSide: c9Side === 'blue' ? 'red' : 'blue', oppName, blueTeamIdx, redTeamIdx, locks, summary, step, complete, profile, shift };
}

/* ---------- Advisor ---------- */

function advisorFor(c) {
  const { d, series, c9Side, oppName, blueTeamIdx, redTeamIdx, locks, summary, step, profile } = c;
  const { champions, model } = c.data;
  const ours = step.team === c9Side;
  const isPick = step.action === 'pick';
  const available = [];
  for (let i = 0; i < champions.length; i++) if (isAvailable(series.draft, locks, i)) available.push(i);
  const st = (i) => profile.championMap?.[i] || profile.champions.find((x) => x.champ === i) || null;
  const oppShort = oppName.length > 14 ? `${oppName.slice(0, 13)}…` : oppName;
  const items = [];

  if (ours && isPick) {
    const base = { blueTeamIdx, redTeamIdx, bluePicks: summary.bluePicks, redPicks: summary.redPicks };
    const ranked = available
      .map((champ) => ({ champ, delta: pickImpact(model, base, champ, step.team) }))
      .sort((a, b) => b.delta - a.delta)
      .slice(0, 4);
    for (const r of ranked) {
      const s = st(r.champ);
      const extra = s && s.picks > 0 ? ` · ${esc(oppShort)} picks it ${pct(s.share)} (${s.picks}/${profile.sample.games}), bans ${pct(s.banShare)}` : '';
      items.push({
        champ: r.champ,
        title: champions[r.champ].name,
        headline: `${r.delta >= 0 ? '+' : '−'}${Math.abs(r.delta).toFixed(1)} pts`,
        tone: r.delta >= 0 ? 'pos' : 'neg',
        detail: `Cloud9 win probability ${r.delta >= 0 ? '+' : '−'}${Math.abs(r.delta).toFixed(1)} pts from this pick${extra}`,
      });
    }
    return { ours, isPick, items, note: `Pick advice: highest win-probability gain for Cloud9 (model trained on ${c.data.meta.games.toLocaleString()} pro games).` };
  }

  if (ours && !isPick) {
    const ranked = available
      .map((champ) => ({ champ, s: st(champ) }))
      .filter((x) => x.s && x.s.picks + x.s.banCount > 0)
      .sort((a, b) => (b.s.picks + 0.75 * b.s.firstPicks + 0.35 * b.s.wins) - (a.s.picks + 0.75 * a.s.firstPicks + 0.35 * a.s.wins))
      .slice(0, 4);
    for (const r of ranked) {
      items.push({
        champ: r.champ,
        title: champions[r.champ].name,
        headline: `${r.s.picks}/${profile.sample.games} picks`,
        tone: 'warn',
        detail: `${esc(oppShort)} pick it ${pct(r.s.share)} of games · ${pct(r.s.winRate)} WR · ${r.s.firstPicks} first picks · ${r.s.banCount} bans`,
      });
    }
    return { ours, isPick, items, note: `Ban advice: remove ${esc(oppShort)}'s most-used picks (sample ${profile.sample.games} games).` };
  }

  if (!ours && isPick) {
    const lateGame = series.draft.gameNo >= 3;
    const score = (s) => {
      if (!s) return -1;
      const g3 = s.byGameNo['3+'];
      if (lateGame && g3.games >= 3) return g3.picks * 2 + s.picks;
      return s.picks * 2 + s.firstPicks;
    };
    const ranked = available
      .map((champ) => ({ champ, s: st(champ) }))
      .filter((x) => x.s && x.s.picks > 0)
      .sort((a, b) => score(b.s) - score(a.s))
      .slice(0, 4);
    for (const r of ranked) {
      const g3 = r.s.byGameNo['3+'];
      const late = lateGame && g3.games >= 3 ? ` · Game 3+ ${g3.picks}/${g3.games} (${pct(g3.share)})` : '';
      items.push({
        champ: r.champ,
        title: champions[r.champ].name,
        headline: `${r.s.picks}/${profile.sample.games} picks`,
        tone: 'opp',
        detail: `picked in ${pct(r.s.share)} of games · ${pct(r.s.winRate)} WR (${r.s.wins}–${r.s.picks - r.s.wins}) · ${r.s.firstPicks} first picks${late}`,
      });
    }
    return { ours, isPick, items, note: `${esc(oppShort)}'s most-picked champions that are still on the board — click to log their pick.` };
  }

  // opponent ban
  const ranked = available
    .map((champ) => ({ champ, s: st(champ) }))
    .filter((x) => x.s && x.s.banCount > 0)
    .sort((a, b) => (b.s.banCount + 0.5 * b.s.firstBans) - (a.s.banCount + 0.5 * a.s.firstBans))
    .slice(0, 4);
  for (const r of ranked) {
    items.push({
      champ: r.champ,
      title: champions[r.champ].name,
      headline: `${r.s.banCount} bans`,
      tone: 'opp',
      detail: `${esc(oppShort)} ban it in ${pct(r.s.banShare)} of games · ${r.s.phase1Bans} in phase 1 · ${r.s.firstBans} as first ban`,
    });
  }
  return { ours, isPick, items, note: `${esc(oppShort)}'s most frequent bans that are still available — click to log their ban.` };
}

/* ---------- Rendering pieces ---------- */

function championCard(champ, ctx, { available, reason, stat, lockOrigin, step }) {
  const ch = ctx.data.champions[champ];
  const cls = available ? 'champ-card' : 'champ-card locked';
  const badge = available ? '' : `<span class="lock-badge">${lockBadgeText(reason, lockOrigin)}</span>`;
  let sub;
  if (stat && (stat.picks > 0 || stat.banCount > 0)) {
    sub = `pick ${pct(stat.share)} · ban ${pct(stat.banShare)}`;
  } else {
    sub = 'no sample';
  }
  let delta = '';
  if (available && step && step.action === 'pick' && step.team === ctx._draftCtx.c9Side) {
    const dd = pickImpact(ctx.data.model, {
      blueTeamIdx: ctx._draftCtx.blueTeamIdx,
      redTeamIdx: ctx._draftCtx.redTeamIdx,
      bluePicks: ctx._draftCtx.summary.bluePicks,
      redPicks: ctx._draftCtx.summary.redPicks,
    }, champ, step.team);
    delta = `<span class="card-delta ${deltaClass(dd)}">${dd >= 0 ? '+' : '−'}${Math.abs(dd).toFixed(1)}</span>`;
  }
  const attrs = available ? `data-action="apply" data-champ="${champ}" role="button" tabindex="0"` : `aria-disabled="true"`;
  const title = available ? `Pick ${ch.name}` : `${ch.name} — ${reason?.label || 'unavailable'}`;
  return `<button class="${cls}" ${attrs} title="${esc(title)}">
      ${champIcon(ch, ctx.cdn, 40)}
      <span class="card-text"><span class="card-name">${esc(ch.name)}</span><span class="card-sub">${esc(sub)}</span></span>
      ${delta}${badge}
    </button>`;
}

function lockBadgeText(reason, lockOrigin) {
  if (!reason) return '';
  if (reason.code === 'fearless') return lockOrigin ? `G${lockOrigin} lock` : 'Locked';
  if (reason.code === 'picked') return 'Picked';
  if (reason.code === 'banned') return 'Banned';
  return 'Locked';
}

function teamPanel(side, c, ctx) {
  const { series, summary, step, locks } = c;
  const name = side === 'blue' ? series.blueName : series.redName;
  const picks = side === 'blue' ? summary.bluePicks : summary.redPicks;
  const bans = side === 'blue' ? summary.blueBans : summary.redBans;
  const champions = ctx.data.champions;
  const slotsHtml = Array.from({ length: 5 }, (_, i) => {
    const ch = picks[i];
    const isCurrent = step && step.team === side && step.action === 'pick' && step.teamPickIndex === i;
    if (ch === undefined) {
      return `<li class="pick-slot empty ${isCurrent ? 'on-clock' : ''}"><span class="slot-tag">P${i + 1}</span><span class="slot-empty">${isCurrent ? 'On the clock' : '—'}</span></li>`;
    }
    return `<li class="pick-slot filled"><span class="slot-tag">P${i + 1}</span>${champIcon(champions[ch], ctx.cdn, 34)}<span class="slot-name">${esc(champions[ch].name)}</span></li>`;
  }).join('');
  const bansHtml = Array.from({ length: 5 }, (_, i) => {
    const ch = bans[i];
    const isCurrent = step && step.team === side && step.action === 'ban' && step.teamBanIndex === i;
    if (ch === undefined) return `<li class="ban-slot empty ${isCurrent ? 'on-clock' : ''}"><span>B${i + 1}</span></li>`;
    return `<li class="ban-slot filled" title="${esc(champions[ch].name)}">${champIcon(champions[ch], ctx.cdn, 26)}</li>`;
  }).join('');
  const isC9 = (side === 'blue') === (c.c9Side === 'blue');
  return `
    <section class="team-panel side-${side}">
      <header class="team-head">
        <div><p class="kicker">${side.toUpperCase()} SIDE${isC9 ? ' · CLOUD9' : ''}</p><h2>${esc(name)}</h2></div>
        <span class="side-score">${seriesScore(series)[side]}</span>
      </header>
      <p class="slots-label">PICKS</p>
      <ol class="pick-slots">${slotsHtml}</ol>
      <p class="slots-label">BANS</p>
      <ol class="ban-slots">${bansHtml}</ol>
    </section>`;
}

function timelineHtml(c, ctx) {
  const { series, summary } = c;
  const champions = ctx.data.champions;
  const picksBySlot = {};
  const bansBySlot = {};
  // reconstruct champion per slot from summary order
  const bluePicks = summary.bluePicks.slice();
  const redPicks = summary.redPicks.slice();
  const blueBans = summary.blueBans.slice();
  const redBans = summary.redBans.slice();
  const bp = { blue: 0, red: 0 };
  const bb = { blue: 0, red: 0 };
  for (const st of DRAFT_SEQUENCE) {
    if (series.draft.slots[st.slot] === null) continue;
    if (st.action === 'pick') picksBySlot[st.slot] = (st.team === 'blue' ? bluePicks : redPicks)[bp[st.team]++];
    else bansBySlot[st.slot] = (st.team === 'blue' ? blueBans : redBans)[bb[st.team]++];
  }
  return DRAFT_SEQUENCE.map((st) => {
    const ch = picksBySlot[st.slot] ?? bansBySlot[st.slot];
    const isCurrent = series.draft.cursor === st.slot;
    const cls = `tl-step side-${st.team} ${st.action} ${isCurrent ? 'current' : ''} ${ch !== undefined ? 'filled' : ''}`;
    if (ch !== undefined) {
      const champ = champions[ch];
      return `<li class="${cls}" title="${esc(`#${st.slot + 1} ${st.team} ${st.action} — ${champ.name}`)}">${champIcon(champ, ctx.cdn, 26)}<span class="tl-tag">${st.action === 'ban' ? 'B' : 'P'}</span></li>`;
    }
    return `<li class="${cls}" title="${esc(`#${st.slot + 1} ${st.team} ${st.action}`)}"><span class="tl-empty">${st.action === 'ban' ? 'BAN' : 'PICK'}</span></li>`;
  }).join('');
}

function probabilityHistory(c, ctx) {
  const { series, c9Side, blueTeamIdx, redTeamIdx } = c;
  const model = ctx.data.model;
  const champions = ctx.data.champions;
  const slots = series.draft.slots;
  const bluePicks = [];
  const redPicks = [];
  const rows = [];
  let prev = blueWinProbability(model, { blueTeamIdx, redTeamIdx, bluePicks: [], redPicks: [] });
  const start = prev;
  for (const st of DRAFT_SEQUENCE) {
    const ch = slots[st.slot];
    if (ch === null || ch === undefined) break;
    let cur = prev;
    if (st.action === 'pick') {
      if (st.team === 'blue') bluePicks.push(ch);
      else redPicks.push(ch);
      cur = blueWinProbability(model, { blueTeamIdx, redTeamIdx, bluePicks, redPicks });
      const blueDelta = (cur - prev) * 100;
      const forC9 = st.team === c9Side ? blueDelta : -blueDelta;
      rows.push({ slot: st.slot, team: st.team, champ: ch, forC9, after: c9Side === 'blue' ? cur : 1 - cur });
      prev = cur;
    } else {
      rows.push({ slot: st.slot, team: st.team, champ: ch, ban: true, after: c9Side === 'blue' ? cur : 1 - cur });
    }
  }
  return { startForC9: c9Side === 'blue' ? start : 1 - start, rows };
}

export function renderDraft(root, ctx) {
  const { state, data } = ctx;
  const d = state.draft;
  const c = deriveContext(ctx);
  ctx._draftCtx = c;
  const { series, step, complete, locks, summary, c9Side, oppName, oppIdx, c9Idx, blueTeamIdx, redTeamIdx, profile } = c;
  const { champions, teams, tournaments, model } = data;
  const c9OnClock = step && step.team === c9Side;
  const score = seriesScore(series);
  const over = isSeriesOver(series);
  const teamOptions = listTeamsWithCounts(data.games, teams)
    .filter((t) => t.idx !== c9Idx)
    .map((t) => [t.idx, `${t.name} · ${t.games} games`]);

  // ---- lock origin (which game picked a locked champion)
  const lockOrigin = new Map();
  for (const g of series.completedGames) {
    for (const ch of [...g.bluePicks, ...g.redPicks]) if (!lockOrigin.has(ch)) lockOrigin.set(ch, g.gameNo);
  }

  // ---- advisor
  const advisor = step ? advisorFor(c) : null;
  const advisorHtml = advisor
    ? `
      <ul class="advisor-list">
        ${advisor.items
          .map(
            (it) => `
          <li>
            <button class="advisor-item" data-action="apply" data-champ="${it.champ}" title="Apply ${esc(it.title)}">
              ${champIcon(champions[it.champ], ctx.cdn, 36)}
              <span class="advisor-text"><strong>${esc(it.title)}</strong><small>${esc(it.detail)}</small></span>
              <span class="advisor-badge tone-${it.tone}">${esc(it.headline)}</span>
            </button>
          </li>`
          )
          .join('')}
        ${advisor.items.length ? '' : '<li class="empty-note">No suggestion — pick a champion below.</li>'}
      </ul>
      <p class="panel-foot">${advisor.note}</p>`
    : '';

  // ---- probability meter + history
  const pBlue = blueWinProbability(model, { blueTeamIdx, redTeamIdx, bluePicks: summary.bluePicks, redPicks: summary.redPicks });
  const pForC9 = c9Side === 'blue' ? pBlue : 1 - pBlue;
  const hist = probabilityHistory(c, ctx);
  const histHtml = hist.rows
    .slice(-8)
    .reverse()
    .map((r) => {
      if (r.ban) return `<li class="hist-row ban"><span>#${r.slot + 1} ${r.team} ban · ${esc(champions[r.champ].name)}</span><span class="hist-val muted">no model effect</span></li>`;
      return `<li class="hist-row"><span>#${r.slot + 1} ${r.team} pick · ${esc(champions[r.champ].name)}</span><span class="hist-val ${r.forC9 >= 0 ? 'delta-pos' : 'delta-neg'}">${r.forC9 >= 0 ? '+' : '−'}${Math.abs(r.forC9).toFixed(1)} pts → ${pct(r.after, 1)}</span></li>`;
    })
    .join('');

  // ---- picker grid
  const picker = d.picker;
  const q = picker.query.trim().toLowerCase();
  const statMap = profile.championMap || {};
  const cards = [];
  for (let i = 0; i < champions.length; i++) {
    const ch = champions[i];
    if (q && !ch.name.toLowerCase().includes(q)) continue;
    if (picker.pos !== 'ALL' && !(ch.positions || []).includes(picker.pos)) continue;
    const reason = step ? unavailableReason(series.draft, locks, i) : { code: 'picked', label: 'Draft complete' };
    const available = step ? reason === null : false;
    cards.push({ i, ch, available, reason, stat: statMap[i] });
  }
  const cmpOpp = (a, b) => {
    const sa = a.stat ? a.stat.presenceCount : 0;
    const sb = b.stat ? b.stat.presenceCount : 0;
    return sb - sa || a.ch.name.localeCompare(b.ch.name);
  };
  cards.sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1;
    if (picker.sort === 'az') return a.ch.name.localeCompare(b.ch.name);
    if (picker.sort === 'pos') return (a.ch.positions[0] || '').localeCompare(b.ch.positions[0] || '') || a.ch.name.localeCompare(b.ch.name);
    return cmpOpp(a, b);
  });
  const pickerCardsHtml = cards.map((x) => championCard(x.i, ctx, { available: x.available, reason: x.reason, stat: x.stat, lockOrigin: lockOrigin.get(x.i), step })).join('');
  const availCount = cards.filter((x) => x.available).length;

  const lockedIcons = locks.any.map(
    (ch) => `<span class="pool-lock" title="${esc(champions[ch].name)} — locked in Game ${lockOrigin.get(ch) || '?'}">${champIcon(champions[ch], ctx.cdn, 26)}</span>`
  ).join('');

  // ---- series history chips
  const historyChips = series.completedGames
    .map((g) => `<span class="game-chip ${g.winner}">G${g.gameNo} · ${esc(g.winner === 'blue' ? series.blueName : series.redName)} won</span>`)
    .join('');

  const stepInfo = complete
    ? `<p class="kicker">DRAFT COMPLETE</p><h2>All 20 steps are in</h2><p class="muted">Record the winner of Game ${series.draft.gameNo} below.</p>`
    : `<p class="kicker">ON THE CLOCK · STEP ${step.slot + 1} / 20</p>
       <h2><span class="side-dot ${step.team}"></span>${esc(step.team === 'blue' ? series.blueName : series.redName)} — ${step.action === 'ban' ? `Ban ${step.teamBanIndex + 1} of 5` : `Pick ${step.teamPickIndex + 1} of 5`}</h2>
       <p class="muted">${step.phase === 1 ? 'First' : 'Second'} ${step.action === 'ban' ? 'ban phase' : 'pick phase'} · ${c9OnClock ? 'Cloud9 is on the clock' : `${esc(oppName)} is on the clock`}</p>`;

  let outcomePanel = '';
  if (complete) {
    outcomePanel = `
      <section class="panel outcome-panel">
        <header class="panel-head"><div><p class="kicker">RESULT · GAME ${series.draft.gameNo}</p><h2>Who won this game?</h2></div></header>
        <div class="outcome-buttons">
          <button class="btn btn-win ${c9Side === 'blue' ? 'side-blue' : 'side-red'}" data-action="winner" data-side="${c9Side}">${esc(C9_NAME)} won</button>
          <button class="btn btn-loss ${c9Side === 'blue' ? 'side-red' : 'side-blue'}" data-action="winner" data-side="${c.oppSide}">${esc(oppName)} won</button>
        </div>
        <p class="panel-foot">Recording the winner opens Game ${series.draft.gameNo + 1} with Fearless locks (if the series is not over) or closes the series.</p>
      </section>`;
  }

  let overBanner = '';
  if (over) {
    const winnerName = score.blue > score.red ? series.blueName : series.redName;
    overBanner = `
      <section class="panel over-banner">
        <div>
          <p class="kicker">SERIES COMPLETE · ${esc(SERIES_FORMATS[series.format].label.toUpperCase())}</p>
          <h2>${esc(winnerName)} win the series ${score.blue}–${score.red}</h2>
          <p class="muted">${esc(series.blueName)} ${score.blue} – ${score.red} ${esc(series.redName)} · ${esc(RULE_SETS[series.ruleSet].label)}</p>
        </div>
        <div class="btn-row">
          <button class="btn" data-action="copy-summary">Copy series summary</button>
          <button class="btn btn-primary" data-action="new-series">New series</button>
        </div>
      </section>`;
  }

  const startPct = hist.startForC9;
  const dFromStart = (pForC9 - startPct) * 100;

  const html = `
    <div class="view-head">
      <div class="view-title">
        <p class="kicker">DRAFT ROOM</p>
        <h1>Fearless Draft war room <span class="grad">${esc(series.blueName)} vs ${esc(series.redName)}</span></h1>
        <p class="lede">Track every pick and ban across the series, let Fearless lock the pool for you, and watch the live win probability react.</p>
      </div>
    </div>

    <div class="draft-controls panel">
      <label class="field"><span>Opponent</span>
        <select id="draft-opponent" data-field="opponent">${optionsHtml(teamOptions, oppIdx)}</select>
      </label>
      <div class="field"><span>Cloud9 side</span>
        <div class="segmented" role="group" aria-label="Cloud9 side">
          <button class="seg ${c9Side === 'blue' ? 'active' : ''}" data-action="set-side" data-side="blue">Blue</button>
          <button class="seg ${c9Side === 'red' ? 'active' : ''}" data-action="set-side" data-side="red">Red</button>
        </div>
      </div>
      <label class="field"><span>Format</span>
        <select id="draft-format" data-field="format">${optionsHtml(Object.values(SERIES_FORMATS).map((f) => [f.id, f.label]), series.format)}</select>
      </label>
      <label class="field"><span>Fearless rule</span>
        <select id="draft-rule" data-field="ruleSet">${optionsHtml(Object.values(RULE_SETS).map((r) => [r.id, r.label]), series.ruleSet)}</select>
      </label>
      <div class="field field-btn"><span>&nbsp;</span><button class="btn" data-action="new-series">New series</button></div>
    </div>
    <p class="rule-note">${esc(RULE_SETS[series.ruleSet].description)}</p>

    ${overBanner}

    <div class="series-bar panel">
      <div class="series-score">
        <span class="score-name side-blue-text">${esc(series.blueName)}</span>
        <span class="score-num">${score.blue}</span>
        <span class="score-dash">–</span>
        <span class="score-num">${score.red}</span>
        <span class="score-name side-red-text">${esc(series.redName)}</span>
      </div>
      <div class="series-meta">
        <span class="chip-static">Game ${series.draft.gameNo}</span>
        <span class="chip-static">${esc(SERIES_FORMATS[series.format].label)}</span>
        <span class="chip-static">${esc(RULE_SETS[series.ruleSet].label)}</span>
        <span class="chip-static">${esc(c9Side === 'blue' ? 'Cloud9 on BLUE' : 'Cloud9 on RED')}</span>
      </div>
      <div class="game-history">${historyChips || '<span class="muted">No games recorded yet</span>'}</div>
    </div>

    <ol class="timeline" aria-label="Draft order">${timelineHtml(c, ctx)}</ol>

    <div class="draft-grid">
      ${teamPanel('blue', c, ctx)}
      <div class="center-col">
        <section class="panel clock-card">${stepInfo}</section>
        <section class="panel prob-card">
          <header class="panel-head"><div><p class="kicker">LIVE WIN PROBABILITY</p><h2>${esc(C9_NAME)} ${pct(pForC9, 1)} <small class="muted">· ${dFromStart >= 0 ? '+' : '−'}${Math.abs(dFromStart).toFixed(1)} pts from draft start</small></h2></div></header>
          ${probBar(c9Side === 'blue' ? pForC9 : 1 - pForC9)}
          <div class="prob-labels"><span class="side-blue-text">${esc(series.blueName)} ${pct(c9Side === 'blue' ? pForC9 : 1 - pForC9, 1)}</span><span class="side-red-text">${esc(series.redName)} ${pct(c9Side === 'red' ? pForC9 : 1 - pForC9, 1)}</span></div>
          <ul class="hist-list">${histHtml || '<li class="empty-note">No picks yet — the bar starts from team ratings and the blue-side advantage.</li>'}</ul>
          <p class="panel-foot">Model: logistic regression on ${data.meta.games.toLocaleString()} pro games (champion picks + team ratings). Remaining picks are held neutral.</p>
        </section>
      </div>
      ${teamPanel('red', c, ctx)}
    </div>

    <div class="draft-lower">
      <section class="panel advisor-card">
        <header class="panel-head"><div><p class="kicker">ADVISOR</p><h2>${step ? (c9OnClock ? 'Recommended for Cloud9' : `Likely ${esc(oppName)} ${step.action}`) : 'Draft complete'}</h2></div><span class="panel-note">${esc(oppName)} · ${profile.sample.games} games in scope</span></header>
        ${advisorHtml || '<p class="empty-note">The draft is complete — record the winner to continue the series.</p>'}
      </section>

      <section class="panel pool-card">
        <header class="panel-head"><div><p class="kicker">FEARLESS POOL</p><h2>${locks.any.length ? `${locks.any.length} champions locked this series` : 'No champions locked yet'}</h2></div></header>
        ${locks.any.length ? `<div class="lock-icons">${lockedIcons}</div>` : '<p class="empty-note">Champions picked in Game 1 will be locked for the rest of the series.</p>'}
        <p class="panel-foot">${series.ruleSet === 'global' ? 'Global Fearless: every champion picked in an earlier game is unavailable to both teams.' : series.ruleSet === 'perTeam' ? 'Per-team Fearless: a team cannot re-pick its own earlier picks.' : 'No Fearless restriction is active.'}</p>
      </section>
    </div>

    ${outcomePanel}

    ${
      complete
        ? ''
        : `<section class="panel picker-panel">
      <header class="panel-head">
        <div><p class="kicker">CHAMPION PICKER</p><h2>${step.team === 'blue' ? esc(series.blueName) : esc(series.redName)} · ${step.action === 'ban' ? 'ban' : 'pick'} ${step.action === 'ban' ? step.teamBanIndex + 1 : step.teamPickIndex + 1}</h2></div>
        <div class="table-tools">
          <input id="draft-query" class="input" type="search" placeholder="Search champion…" value="${esc(picker.query)}" autocomplete="off">
          <select id="draft-sort" class="input input-select" data-field="pickerSort">${optionsHtml([['opp', 'Opponent priority'], ['pos', 'Position'], ['az', 'A–Z']], picker.sort)}</select>
        </div>
      </header>
      <div class="picker-bar">
        <div class="chip-row" role="group" aria-label="Filter by position">
          <button class="chip ${picker.pos === 'ALL' ? 'active' : ''}" data-draft-pos="ALL">All</button>
          ${POSITIONS.map((p) => `<button class="chip ${picker.pos === p ? 'active' : ''}" data-draft-pos="${p}">${esc(posLabel([p]))}</button>`).join('')}
        </div>
        <div class="picker-actions">
          <span class="muted picker-count">${availCount} available</span>
          <button class="btn btn-small" data-action="undo" ${series.draft.cursor === 0 ? 'disabled' : ''}>↶ Undo</button>
          <button class="btn btn-small" data-action="reset-game" ${series.draft.cursor === 0 ? 'disabled' : ''}>Reset game draft</button>
        </div>
      </div>
      <div class="champ-grid">${pickerCardsHtml || '<p class="empty-note">No champion matches this search.</p>'}</div>
    </section>`
    }

    <p class="foot-note">Opponent scouting numbers in this view follow the Scout scope (league: ${esc(state.scout.league)}, season: ${esc(state.scout.season)}). Change them in the Scout tab.</p>
  `;
  rerenderPreservingFocus(root, html);
}

function resetSeries(ctx, opts = {}) {
  const { state } = ctx;
  const d = state.draft;
  if (!opts.silent && isSeriesDirty(d.series)) {
    const ok = ctx.confirm('Start a new series? The current series progress will be cleared.');
    if (!ok) return;
  }
  d.series = buildSeriesFromSettings(d, ctx.data.teams);
  ctx.save();
  ctx.render();
}

export function bindDraft(root, ctx) {
  const apply = (champ) => {
    const c = deriveContext(ctx);
    if (!c.step) return;
    try {
      ctx.state.draft.series = { ...ctx.state.draft.series, draft: applyChampion(ctx.state.draft.series.draft, champ, c.locks) };
      ctx.save();
      ctx.render();
    } catch (err) {
      ctx.toast(err.message);
    }
  };
  root.addEventListener('change', (e) => {
    const t = e.target;
    const d = ctx.state.draft;
    if (t.dataset.field === 'opponent') {
      if (isSeriesDirty(d.series) && !ctx.confirm('Change opponent? The current series progress will be cleared.')) {
        ctx.render();
        return;
      }
      d.opponentIdx = Number(t.value);
      d.series = buildSeriesFromSettings(d, ctx.data.teams);
      ctx.save();
      ctx.render();
    } else if (t.dataset.field === 'format') {
      if (isSeriesDirty(d.series) && !ctx.confirm('Change series format? The current series progress will be cleared.')) {
        ctx.render();
        return;
      }
      d.format = t.value;
      d.series = buildSeriesFromSettings(d, ctx.data.teams);
      ctx.save();
      ctx.render();
    } else if (t.dataset.field === 'ruleSet') {
      if (isSeriesDirty(d.series) && !ctx.confirm('Change Fearless rule? The current series progress will be cleared.')) {
        ctx.render();
        return;
      }
      d.ruleSet = t.value;
      d.series = buildSeriesFromSettings(d, ctx.data.teams);
      ctx.save();
      ctx.render();
    } else if (t.dataset.field === 'pickerSort') {
      d.picker.sort = t.value;
      ctx.save();
      ctx.render();
    }
  });
  root.addEventListener('input', (e) => {
    if (e.target.id === 'draft-query') {
      ctx.state.draft.picker.query = e.target.value;
      ctx.render();
    }
  });
  root.addEventListener('click', (e) => {
    const posBtn = e.target.closest('[data-draft-pos]');
    if (posBtn) {
      ctx.state.draft.picker.pos = posBtn.dataset.draftPos;
      ctx.save();
      ctx.render();
      return;
    }
    const applyBtn = e.target.closest('[data-action="apply"]');
    if (applyBtn) {
      apply(Number(applyBtn.dataset.champ));
      return;
    }
    const sideBtn = e.target.closest('[data-action="set-side"]');
    if (sideBtn) {
      const d = ctx.state.draft;
      if (d.c9Side === sideBtn.dataset.side) return;
      if (isSeriesDirty(d.series) && !ctx.confirm('Swap Cloud9 side? The current series progress will be cleared.')) return;
      d.c9Side = sideBtn.dataset.side;
      d.series = buildSeriesFromSettings(d, ctx.data.teams);
      ctx.save();
      ctx.render();
      return;
    }
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'undo') {
      const s = ctx.state.draft.series;
      ctx.state.draft.series = { ...s, draft: undoChampion(s.draft) };
      ctx.save();
      ctx.render();
    } else if (action === 'reset-game') {
      const s = ctx.state.draft.series;
      if (s.draft.cursor === 0) return;
      if (!ctx.confirm('Clear the current game draft? Earlier games in the series are kept.')) return;
      ctx.state.draft.series = restartCurrentGame(s);
      ctx.save();
      ctx.render();
    } else if (action === 'new-series') {
      resetSeries(ctx);
    } else if (action === 'winner') {
      const s = ctx.state.draft.series;
      if (!isDraftComplete(s.draft)) return;
      try {
        const next = finishGame(s, e.target.closest('[data-side]').dataset.side);
        ctx.state.draft.series = next;
        ctx.save();
        ctx.render();
        ctx.toast(isSeriesOver(next) ? 'Series complete.' : `Game ${next.completedGames.length} recorded — Game ${next.draft.gameNo} starts with Fearless locks.`);
      } catch (err) {
        ctx.toast(err.message);
      }
    } else if (action === 'copy-summary') {
      const s = ctx.state.draft.series;
      const text = seriesSummaryText(s, (i) => ctx.data.champions[i].name, RULE_SETS[s.ruleSet].label);
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(() => ctx.toast('Series summary copied to clipboard.'), () => ctx.toast('Could not copy — clipboard is blocked.'));
      } else {
        ctx.toast('Clipboard is not available in this browser.');
      }
    }
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('[data-action="apply"]');
    if (card && card.tagName !== 'BUTTON') {
      e.preventDefault();
      apply(Number(card.dataset.champ));
    }
  });
}
