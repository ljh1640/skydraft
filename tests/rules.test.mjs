import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DRAFT_SEQUENCE,
  RULE_SETS,
  SERIES_FORMATS,
  createDraftState,
  currentStep,
  draftSummary,
  isDraftComplete,
  applyChampion,
  undoChampion,
  clearDraft,
  computeFearlessLocks,
  unavailableReason,
  isAvailable,
  createSeries,
  locksForSeries,
  finishGame,
  seriesScore,
  isSeriesOver,
  restartCurrentGame,
  seriesSummaryText,
} from '../src/core/rules.js';

function playDraft(state, locks, start = 0) {
  let s = state;
  for (let i = start; i < DRAFT_SEQUENCE.length; i++) {
    let c = 0;
    while (!isAvailable(s, locks, c)) c++;
    s = applyChampion(s, c, locks);
  }
  return s;
}

test('draft sequence: 20 steps in the standard pro order', () => {
  assert.equal(DRAFT_SEQUENCE.length, 20);
  const teamsActions = DRAFT_SEQUENCE.map((s) => `${s.team}:${s.action}`);
  assert.deepEqual(teamsActions.slice(0, 6), ['blue:ban', 'red:ban', 'blue:ban', 'red:ban', 'blue:ban', 'red:ban']);
  assert.deepEqual(teamsActions.slice(6, 12), ['blue:pick', 'red:pick', 'red:pick', 'blue:pick', 'blue:pick', 'red:pick']);
  assert.deepEqual(teamsActions.slice(12, 16), ['red:ban', 'blue:ban', 'red:ban', 'blue:ban']);
  assert.deepEqual(teamsActions.slice(16, 20), ['red:pick', 'blue:pick', 'blue:pick', 'red:pick']);
  assert.equal(DRAFT_SEQUENCE.filter((s) => s.action === 'ban').length, 10);
  assert.equal(DRAFT_SEQUENCE.filter((s) => s.action === 'pick').length, 10);
  for (const team of ['blue', 'red']) {
    assert.equal(DRAFT_SEQUENCE.filter((s) => s.team === team && s.action === 'ban').length, 5);
    assert.equal(DRAFT_SEQUENCE.filter((s) => s.team === team && s.action === 'pick').length, 5);
  }
  assert.equal(DRAFT_SEQUENCE[0].phase, 1);
  assert.equal(DRAFT_SEQUENCE[12].phase, 2);
});

test('team-relative pick and ban indices run 0..4 for each team', () => {
  for (const team of ['blue', 'red']) {
    const pickIdx = DRAFT_SEQUENCE.filter((s) => s.team === team && s.action === 'pick').map((s) => s.teamPickIndex);
    const banIdx = DRAFT_SEQUENCE.filter((s) => s.team === team && s.action === 'ban').map((s) => s.teamBanIndex);
    assert.deepEqual(pickIdx, [0, 1, 2, 3, 4]);
    assert.deepEqual(banIdx, [0, 1, 2, 3, 4]);
  }
});

test('draft state machine: applies, rejects duplicates, undoes and clears', () => {
  let s = createDraftState({ ruleSet: 'global', gameNo: 1, blueName: 'Cloud9', redName: 'T1' });
  assert.equal(currentStep(s).team, 'blue');
  assert.equal(currentStep(s).action, 'ban');
  s = applyChampion(s, 10, computeFearlessLocks([], 'global'));
  assert.equal(s.cursor, 1);
  assert.equal(currentStep(s).team, 'red');
  assert.throws(() => applyChampion(s, 10, null), /unavailable/i);
  const undone = undoChampion(s);
  assert.equal(undone.cursor, 0);
  assert.equal(undone.slots[0], null);
  const cleared = clearDraft(s);
  assert.equal(cleared.cursor, 0);
  assert.deepEqual(cleared.slots, Array(20).fill(null));
  // input was not mutated
  assert.equal(s.slots[0], 10);
});

test('a full draft fills 5 picks and 5 bans per team and completes at 20', () => {
  let s = createDraftState({});
  const locks = computeFearlessLocks([], 'global');
  s = playDraft(s, locks);
  assert.ok(isDraftComplete(s));
  assert.equal(currentStep(s), null);
  const sum = draftSummary(s);
  assert.equal(sum.bluePicks.length, 5);
  assert.equal(sum.redPicks.length, 5);
  assert.equal(sum.blueBans.length, 5);
  assert.equal(sum.redBans.length, 5);
  assert.equal(new Set(s.slots).size, 20);
  assert.throws(() => applyChampion(s, 99, locks), /complete/i);
});

test('global Fearless locks every champion picked earlier in the series (by either team)', () => {
  const completed = [
    { bluePicks: [1, 2, 3, 4, 5], redPicks: [6, 7, 8, 9, 10], blueBans: [20, 21, 22, 23, 24], redBans: [25, 26, 27, 28, 29] },
  ];
  const locks = computeFearlessLocks(completed, 'global');
  assert.deepEqual(locks.any, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(locks.blue.length, 0);
  const s = createDraftState({ ruleSet: 'global', gameNo: 2 });
  // bans from game 1 are NOT locked
  assert.equal(isAvailable(s, locks, 20), true);
  // picks from either team are locked
  assert.equal(isAvailable(s, locks, 1), false);
  assert.equal(isAvailable(s, locks, 10), false);
  assert.equal(unavailableReason(s, locks, 10).code, 'fearless');
  assert.throws(() => applyChampion(s, 10, locks), /Fearless/i);
});

test('per-team Fearless locks only the picking team; the opponent can still take it', () => {
  const completed = [{ bluePicks: [1, 2, 3, 4, 5], redPicks: [6, 7, 8, 9, 10] }];
  const locks = computeFearlessLocks(completed, 'perTeam');
  assert.deepEqual(locks.blue, [1, 2, 3, 4, 5]);
  assert.deepEqual(locks.red, [6, 7, 8, 9, 10]);
  const s = createDraftState({ ruleSet: 'perTeam', gameNo: 2 });
  // first step: blue bans -> blue cannot pick champion 1 later but can still ban it; availability for ban step checks the blue list
  assert.equal(isAvailable(s, locks, 1), false); // blue's own champion
  // red step (after blue bans something else)
  const s2 = applyChampion(s, 30, locks);
  assert.equal(isAvailable(s2, locks, 1), true); // red may pick blue's champion
  assert.equal(isAvailable(s2, locks, 6), false); // red cannot reuse its own
});

test('no Fearless: earlier picks are not restricted', () => {
  const completed = [{ bluePicks: [1, 2, 3, 4, 5], redPicks: [6, 7, 8, 9, 10] }];
  const locks = computeFearlessLocks(completed, 'none');
  assert.deepEqual(locks, { any: [], blue: [], red: [] });
  const s = createDraftState({ ruleSet: 'none', gameNo: 2 });
  assert.equal(isAvailable(s, locks, 1), true);
});

test('series: finishGame records the result, opens the next game with Fearless locks, ends at 3 wins (Bo5)', () => {
  let series = createSeries({ ruleSet: 'global', format: 'bo5', blueName: 'Cloud9', redName: 'T1' });
  assert.equal(series.draft.gameNo, 1);
  assert.throws(() => finishGame(series, 'blue'), /Complete the draft/i);

  series = { ...series, draft: playDraft(series.draft, locksForSeries(series)) };
  const g1Picks = draftSummary(series.draft);
  series = finishGame(series, 'blue');
  assert.equal(series.completedGames.length, 1);
  assert.equal(series.draft.gameNo, 2);
  assert.deepEqual(seriesScore(series), { blue: 1, red: 0 });

  const locks = locksForSeries(series);
  const allG1Picks = [...g1Picks.bluePicks, ...g1Picks.redPicks].sort((a, b) => a - b);
  assert.deepEqual(locks.any, allG1Picks);

  // champions picked in game 1 are unavailable in game 2
  const firstStep = series.draft;
  for (const c of allG1Picks) assert.equal(isAvailable(firstStep, locks, c), false);

  // continue the series: blue wins games 2 and 3 → series over 3–0
  for (let i = 0; i < 2; i++) {
    series = { ...series, draft: playDraft(series.draft, locksForSeries(series)) };
    series = finishGame(series, 'blue');
  }
  assert.deepEqual(seriesScore(series), { blue: 3, red: 0 });
  assert.equal(isSeriesOver(series), true);
  assert.equal(series.completedGames.length, 3);
  // finished series is not mutated further
  const finished = finishGame(series, 'red');
  assert.equal(finished.completedGames.length, 3);
});

test('series: Bo3 ends at two wins; restartCurrentGame keeps previous results', () => {
  let series = createSeries({ ruleSet: 'global', format: 'bo3', blueName: 'Cloud9', redName: 'Gen.G' });
  series = { ...series, draft: playDraft(series.draft, locksForSeries(series)) };
  series = finishGame(series, 'red');
  series = restartCurrentGame(series);
  assert.equal(series.completedGames.length, 1);
  assert.equal(series.draft.gameNo, 2);
  assert.equal(series.draft.cursor, 0);
  series = { ...series, draft: playDraft(series.draft, locksForSeries(series)) };
  series = finishGame(series, 'red');
  assert.deepEqual(seriesScore(series), { blue: 0, red: 2 });
  assert.equal(isSeriesOver(series), true);
});

test('summary text lists every game with picks and bans', () => {
  let series = createSeries({ ruleSet: 'global', format: 'bo3', blueName: 'Cloud9', redName: 'T1' });
  series = { ...series, draft: playDraft(series.draft, locksForSeries(series)) };
  series = finishGame(series, 'blue');
  const names = (i) => `C${i}`;
  const text = seriesSummaryText(series, names, RULE_SETS.global.label);
  assert.match(text, /Cloud9 1–0 T1/);
  assert.match(text, /Game 1 — Cloud9 won/);
  assert.match(text, /C0/);
});

test('series JSON round-trips (localStorage persistence)', () => {
  let series = createSeries({ ruleSet: 'global', format: 'bo5', blueName: 'Cloud9', redName: 'T1' });
  series = { ...series, draft: playDraft(series.draft, locksForSeries(series)) };
  series = finishGame(series, 'blue');
  const copy = JSON.parse(JSON.stringify(series));
  assert.deepEqual(copy.completedGames, series.completedGames);
  assert.equal(copy.draft.gameNo, 2);
  assert.deepEqual(locksForSeries(copy), locksForSeries(series));
  assert.equal(SERIES_FORMATS.bo5.maxGames, 5);
});
