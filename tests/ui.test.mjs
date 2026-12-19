/**
 * UI smoke tests — render every view against the real dataset with a minimal fake DOM and
 * exercise the delegated event wiring (filters, applying picks, recording results).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// minimal globals used by the UI helpers
globalThis.document = { activeElement: null, getElementById: () => null };

const { renderScout, bindScout } = await import('../src/ui/scout.js');
const { renderDraft, bindDraft, buildSeriesFromSettings } = await import('../src/ui/draft.js');
const { renderModel } = await import('../src/ui/model.js');
const { draftSummary, isDraftComplete, isAvailable, locksForSeries } = await import('../src/core/rules.js');

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data');
const load = (f) => JSON.parse(readFileSync(join(DATA, f), 'utf8'));
const data = {
  games: load('games.json'),
  champions: load('champions.json'),
  teams: load('teams.json'),
  tournaments: load('tournaments.json'),
  model: load('model.json'),
  meta: load('meta.json'),
};

function fakeRoot() {
  return {
    innerHTML: '',
    listeners: {},
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
    emit(type, event) {
      for (const fn of this.listeners[type] || []) fn(event);
    },
  };
}

function makeClickTarget(dataset) {
  const node = { dataset, tagName: 'BUTTON' };
  return {
    dataset,
    closest(sel) {
      const m = sel.match(/^\[data-([a-z-]+)(?:="([^"]+)")?\]$/);
      if (!m) return null;
      const key = m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (!(key in dataset)) return null;
      if (m[2] !== undefined && String(dataset[key]) !== m[2]) return null;
      return node;
    },
  };
}

function makeState() {
  const state = {
    view: 'scout',
    scout: { opponentIdx: data.teams.indexOf('T1'), league: 'ALL', season: '2026', side: 'ALL', gameNo: 'ALL', query: '', pos: 'ALL', sort: 'picks' },
    draft: {
      opponentIdx: data.teams.indexOf('T1'),
      c9Side: 'blue',
      format: 'bo5',
      ruleSet: 'global',
      picker: { query: '', pos: 'ALL', sort: 'opp' },
      series: null,
    },
  };
  state.draft.series = buildSeriesFromSettings(state.draft, data.teams);
  return state;
}

function makeCtx(state) {
  const toasts = [];
  let renderCount = 0;
  const ctx = {
    state,
    data,
    cdn: data.meta.imageCdn,
    toasts,
    get renderCount() { return renderCount; },
    save() {},
    render() { renderCount++; },
    toast(m) { toasts.push(m); },
    confirm() { return true; },
    openDraft() {},
  };
  return ctx;
}

test('scout view renders insights, boards, table and reacts to filters', () => {
  const state = makeState();
  const ctx = makeCtx(state);
  const root = fakeRoot();
  bindScout(root, ctx);
  renderScout(root, ctx);
  const html = root.innerHTML;
  assert.match(html, /OPPONENT SCOUT/);
  assert.match(html, /How <span class="grad">T1<\/span> draft/);
  assert.match(html, /insight-card/);
  assert.match(html, /PICK PRIORITY/);
  assert.match(html, /BAN MAP/);
  assert.match(html, /FEARLESS SHIFT/);
  assert.match(html, /COUNTER PLAN/);
  assert.match(html, /CHAMPION POOL/);
  assert.match(html, /pool-table/);
  assert.match(html, /data-field="team"/);
  // the sample chip should reflect the T1 2026 scope (155 games)
  assert.match(html, /<strong>155<\/strong> games/);

  // change opponent to Gen.G
  const genG = data.teams.indexOf('Gen.G');
  ctx.state.scout.opponentIdx = genG;
  // the handler reads e.target.dataset.field === 'team' and value
  root.emit('change', { target: { dataset: { field: 'team' }, value: String(genG) } });
  assert.equal(state.scout.opponentIdx, genG);
  renderScout(root, ctx);
  assert.match(root.innerHTML, /How <span class="grad">Gen\.G<\/span> draft/);

  // position chip filter
  root.emit('click', { target: makeClickTarget({ pos: 'JUNGLE' }) });
  assert.equal(state.scout.pos, 'JUNGLE');
  renderScout(root, ctx);
  assert.match(root.innerHTML, /class="chip active" data-pos="JUNGLE"/);

  // search input
  root.emit('input', { target: { id: 'scout-query', value: 'lee' } });
  assert.equal(state.scout.query, 'lee');
  renderScout(root, ctx);
  assert.match(root.innerHTML, /Lee Sin/);
  assert.doesNotMatch(root.innerHTML, /<strong>Ambessa<\/strong><small>/);
});

test('scout view handles an empty scope gracefully (no games for a team in a filter)', () => {
  const state = makeState();
  state.scout.opponentIdx = data.teams.indexOf('Cloud9');
  state.scout.league = 'LPL';
  const ctx = makeCtx(state);
  const root = fakeRoot();
  renderScout(root, ctx);
  assert.match(root.innerHTML, /No games match these filters/);
});

test('draft room renders the on-clock board, advisor, picker, probability and applies picks end-to-end', () => {
  const state = makeState();
  const ctx = makeCtx(state);
  const root = fakeRoot();
  bindDraft(root, ctx);

  renderDraft(root, ctx);
  let html = root.innerHTML;
  assert.match(html, /DRAFT ROOM/);
  assert.match(html, /ON THE CLOCK · STEP 1 \/ 20/);
  assert.match(html, /CHAMPION PICKER/);
  assert.match(html, /LIVE WIN PROBABILITY/);
  assert.match(html, /ADVISOR/);
  assert.match(html, /FEARLESS POOL/);
  assert.match(html, /champ-card/);
  assert.match(html, /Cloud9 on BLUE/);

  // apply all 20 steps by clicking the first available champion card in the grid (index order)
  const locks = locksForSeries(state.draft.series);
  let cursor = 0;
  while (!isDraftComplete(state.draft.series.draft)) {
    let champ = 0;
    while (!isAvailable(state.draft.series.draft, locks, champ)) champ++;
    const before = state.draft.series.draft.cursor;
    root.emit('click', { target: makeClickTarget({ action: 'apply', champ: String(champ) }) });
    assert.equal(state.draft.series.draft.cursor, before + 1, `step ${before} applied`);
    cursor++;
    assert.ok(cursor <= 20);
  }
  renderDraft(root, ctx);
  html = root.innerHTML;
  assert.match(html, /DRAFT COMPLETE/);
  assert.match(html, /Who won this game\?/);
  assert.match(html, /data-action="winner"/);
  assert.doesNotMatch(html, /CHAMPION PICKER/);

  const summaryG1 = draftSummary(state.draft.series.draft);
  // record Cloud9 (blue) win
  root.emit('click', { target: makeClickTarget({ action: 'winner', side: 'blue' }) });
  assert.equal(state.draft.series.completedGames.length, 1);
  assert.equal(state.draft.series.draft.gameNo, 2);
  assert.equal(state.draft.series.draft.cursor, 0);

  renderDraft(root, ctx);
  html = root.innerHTML;
  assert.match(html, /Game 2/);
  // game 1 picks are now locked by global Fearless
  const locks2 = locksForSeries(state.draft.series);
  assert.deepEqual(locks2.any, [...new Set([...summaryG1.bluePicks, ...summaryG1.redPicks])].sort((a, b) => a - b));
  assert.match(html, /champions locked this series/);
  assert.match(html, /lock-badge/);

  // undo is disabled at cursor 0; apply one step then undo
  root.emit('click', { target: makeClickTarget({ action: 'apply', champ: '0' }) });
  assert.equal(state.draft.series.draft.cursor, 1);
  root.emit('click', { target: makeClickTarget({ action: 'undo' }) });
  assert.equal(state.draft.series.draft.cursor, 0);

  // change opponent resets the series
  const genG = data.teams.indexOf('Gen.G');
  root.emit('change', { target: { dataset: { field: 'opponent' }, value: String(genG) } });
  assert.equal(state.draft.opponentIdx, genG);
  assert.equal(state.draft.series.redName, 'Gen.G');
  assert.equal(state.draft.series.completedGames.length, 0);
});

test('draft room: red side, per-team Fearless and advisor candidates respond to the state', () => {
  const state = makeState();
  state.draft.c9Side = 'red';
  state.draft.ruleSet = 'perTeam';
  state.draft.series = buildSeriesFromSettings(state.draft, data.teams);
  const ctx = makeCtx(state);
  const root = fakeRoot();
  bindDraft(root, ctx);
  renderDraft(root, ctx);
  let html = root.innerHTML;
  assert.match(html, /Cloud9 on RED/);
  assert.match(html, /Per-team Fearless/);
  assert.match(html, /T1/); // blue = opponent
  // blue (T1) bans first; advisor should suggest an opponent ban
  assert.match(html, /Likely T1 ban/);
  // click a side toggle → new series with Cloud9 blue
  root.emit('click', { target: makeClickTarget({ action: 'set-side', side: 'blue' }) });
  assert.equal(state.draft.c9Side, 'blue');
  assert.equal(state.draft.series.blueName, 'Cloud9');
});

test('model view renders provenance, metrics, calibration and links', () => {
  const state = makeState();
  const ctx = makeCtx(state);
  const root = { innerHTML: '' };
  renderModel(root, ctx);
  const html = root.innerHTML;
  assert.match(html, /MODEL &amp; DATA/);
  assert.match(html, /4,936/);
  assert.match(html, /Leaguepedia/);
  assert.match(html, /49,360/);
  assert.match(html, /logLoss|Log loss/);
  assert.match(html, /Baseline/);
  assert.match(html, /Calibration bin/);
  assert.match(html, /docs\/METHODOLOGY\.md/);
  assert.match(html, /github\.com\/ljh1640\/skydraft/);
});
