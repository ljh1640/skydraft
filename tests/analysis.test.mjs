import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  teamPerspectives,
  summarizeSample,
  byGameNumber,
  computeProfile,
  championSplit,
  fearlessShift,
  listTeamsWithCounts,
} from '../src/core/analysis.js';
import { buildInsights, buildCounterPlan } from '../src/core/insights.js';
import { blueWinProbability, draftLogit, pickImpact, sigmoid } from '../src/core/winprob.js';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data');
const load = (f) => JSON.parse(readFileSync(join(DATA, f), 'utf8'));
const games = load('games.json');
const champions = load('champions.json');
const teams = load('teams.json');
const tournaments = load('tournaments.json');
const model = load('model.json');

const T = tournaments;
const champName = (i) => champions[i].name;

// ---------- synthetic fixture ----------
// Team 2 (teamIdx=1) plays 4 games in 2 series: series A g1+g3, series B g1+g2.
const fixture = [
  // series 0, game 1: team 1 is blue (a=1) and wins; picks [0,1,2,3,4], bans [5,6,7,8,9]
  { s: 0, g: 1, d: '2026-01-01', t: 0, a: 1, b: 0, w: 1, p: '26.1', l: 1800, x: [0, 1, 2, 3, 4], y: [10, 11, 12, 13, 14], n: [5, 6, 7, 8, 9], m: [15, 16, 17, 18, 19] },
  // series 0, game 3: team 1 is red (b=1) and loses; picks [0,1,2,3,4] (same champs appear in synthetic data only)
  { s: 0, g: 3, d: '2026-01-02', t: 0, a: 0, b: 1, w: 1, p: '26.1', l: 1800, x: [20, 21, 22, 23, 24], y: [0, 1, 25, 26, 27], n: [28, 29, 30, 31, 32], m: [33, 34, 35, 36, 37] },
  // series 1, game 1: team 1 is red (b=1) and wins; picks [0, 5, 6, 7, 8]
  { s: 1, g: 1, d: '2026-02-01', t: 0, a: 0, b: 1, w: 2, p: '26.1', l: 1800, x: [40, 41, 42, 43, 44], y: [0, 5, 6, 7, 8], n: [45, 46, 47, 48, 49], m: [50, 51, 52, 53, 54] },
  // series 1, game 2: team 1 is blue (a=1) and wins; picks [0, 1, 55, 56, 57]
  { s: 1, g: 2, d: '2026-02-02', t: 0, a: 1, b: 0, w: 1, p: '26.2', l: 1800, x: [0, 1, 55, 56, 57], y: [58, 59, 60, 61, 62], n: [63, 64, 65, 66, 67], m: [68, 69, 70, 71, 72] },
  // an unrelated game
  { s: 2, g: 1, d: '2026-02-03', t: 0, a: 3, b: 4, w: 1, p: '26.2', l: 1800, x: [0, 1, 2, 3, 4], y: [5, 6, 7, 8, 9], n: [10, 11, 12, 13, 14], m: [15, 16, 17, 18, 19] },
];
const fixTournaments = [{ name: 'Test', league: 'LCK' }];

test('teamPerspectives: side, perspective and filters', () => {
  const all = teamPerspectives(fixture, 1, {}, fixTournaments);
  assert.equal(all.length, 4);
  assert.equal(all[0].side, 'blue');
  assert.equal(all[0].won, true);
  assert.deepEqual(all[0].picks, [0, 1, 2, 3, 4]);
  assert.deepEqual(all[0].bans, [5, 6, 7, 8, 9]);
  assert.equal(all[1].side, 'red');
  assert.equal(all[1].won, false);
  assert.deepEqual(all[1].picks, [0, 1, 25, 26, 27]);
  assert.equal(teamPerspectives(fixture, 1, { side: 'red' }, fixTournaments).length, 2);
  assert.equal(teamPerspectives(fixture, 1, { gameNo: '1' }, fixTournaments).length, 2);
  assert.equal(teamPerspectives(fixture, 1, { gameNo: '3+' }, fixTournaments).length, 1);
  assert.equal(teamPerspectives(fixture, 1, { league: 'LPL' }, fixTournaments).length, 0);
  assert.equal(teamPerspectives(fixture, 1, { season: '2025' }, fixTournaments).length, 0);
  assert.equal(teamPerspectives(fixture, 1, { patch: '26.2' }, fixTournaments).length, 1);
});

test('summarizeSample and byGameNumber on the fixture', () => {
  const persp = teamPerspectives(fixture, 1, {}, fixTournaments);
  const s = summarizeSample(persp);
  assert.deepEqual({ games: s.games, wins: s.wins, losses: s.losses, series: s.series }, { games: 4, wins: 3, losses: 1, series: 2 });
  assert.equal(s.winRate, 0.75);
  assert.deepEqual(s.dateRange, ['2026-01-01', '2026-02-02']);
  assert.deepEqual({ games: s.blue.games, wins: s.blue.wins }, { games: 2, wins: 2 });
  assert.deepEqual({ games: s.red.games, wins: s.red.wins }, { games: 2, wins: 1 });
  const gn = Object.fromEntries(byGameNumber(persp).map((r) => [r.key, r]));
  assert.deepEqual({ games: gn['1'].games, wins: gn['1'].wins }, { games: 2, wins: 2 });
  assert.deepEqual({ games: gn['2'].games, wins: gn['2'].wins }, { games: 1, wins: 1 });
  assert.deepEqual({ games: gn['3+'].games, wins: gn['3+'].wins }, { games: 1, wins: 0 });
});

test('computeProfile: picks, win rates, first picks, bans and presence', () => {
  const prof = computeProfile(fixture, 1, {}, fixTournaments);
  assert.equal(prof.sample.games, 4);
  const c0 = prof.championMap[0];
  assert.equal(c0.picks, 4);
  assert.equal(c0.wins, 3);
  assert.equal(c0.winRate, 0.75);
  assert.equal(c0.share, 1);
  assert.equal(c0.firstPicks, 4);
  assert.equal(c0.firstPickShare, 1);
  assert.equal(c0.banCount, 0);
  assert.equal(c0.presenceShare, 1);
  // champion 5: picked once by team 1 (series 1 game 1, slot 1) and banned once (series 0 game 1)
  const c5 = prof.championMap[5];
  assert.equal(c5.picks, 1);
  assert.equal(c5.slots[1], 1);
  assert.equal(c5.banCount, 1);
  assert.equal(c5.firstBans, 1);
  assert.equal(c5.phase1Bans, 1);
  assert.equal(c5.presenceCount, 2);
  // champion 0 is the most picked
  assert.equal(prof.picks[0].champ, 0);
  // champion 15..19 were red team (team 0) bans in game where team 1 was blue -> not counted for team 1
  assert.equal(prof.championMap[15], undefined);
  // ban order: slot 0 is a "first ban"
  assert.equal(prof.bans[0].firstBans, 1);
});

test('championSplit buckets sum to the sample', () => {
  const persp = teamPerspectives(fixture, 1, {}, fixTournaments);
  const split = championSplit(persp, 0);
  // champ 0 was picked by team 1 in all 4 games (picked bucket 4)
  assert.equal(split.picked.games, 4);
  assert.equal(split.picked.wins, 3);
  assert.equal(split.picked.winRate, 0.75);
  const split2 = championSplit(persp, 5);
  assert.equal(split2.picked.games, 1);
  assert.equal(split2.banned.games, 1);
  assert.equal(split2.onBoard.games, 2);
  const total = split2.picked.games + split2.oppPicked.games + split2.banned.games + split2.onBoard.games;
  assert.equal(total, 4);
});

test('fearlessShift: Game 1 vs Game 3+ pools and win rates', () => {
  const shift = fearlessShift(fixture, 1, {}, fixTournaments);
  assert.equal(shift.g1.games, 2);
  assert.equal(shift.g1.wins, 2);
  assert.equal(shift.g3.games, 1);
  assert.equal(shift.g3.wins, 0);
  assert.equal(shift.g3.winRate, 0);
  // Game 1 picks: [0,1,2,3,4] and [0,5,6,7,8] -> champ 0 twice
  assert.deepEqual(shift.g1Top[0], { champ: 0, count: 2, share: 1 });
  // Game 3+ picks: [0,1,25,26,27] -> 0 and 1; 25,26,27 are new in Game 3+
  const fallbackChamps = shift.fallbacksInG3.map((f) => f.champ).sort((a, b) => a - b);
  assert.deepEqual(fallbackChamps, [25, 26, 27]);
  assert.equal(shift.distinctPicked, 15);
  // the fixture's series only list 2 games each, so no series qualifies as "3+ games"
  assert.equal(shift.seriesWith3Plus, 0);
  assert.equal(shift.avgDistinctPerSeries, null);
});

test('fearlessShift: three-game series counts distinct champions per series', () => {
  const g = (gn, x) => ({ s: 7, g: gn, d: '2026-03-01', t: 0, a: 1, b: 0, w: 1, p: '26.5', l: 1800, x, y: [100, 101, 102, 103, 104], n: [105, 106, 107, 108, 109], m: [110, 111, 112, 113, 114] });
  const three = [g(1, [0, 1, 2, 3, 4]), g(2, [5, 6, 7, 8, 9]), g(3, [10, 11, 12, 13, 14])];
  const shift = fearlessShift(three, 1, {}, fixTournaments);
  assert.equal(shift.seriesWith3Plus, 1);
  assert.equal(shift.avgDistinctPerSeries, 15);
  assert.equal(shift.g1.games, 1);
  assert.equal(shift.g2.games, 1);
  assert.equal(shift.g3.games, 1);
  assert.equal(shift.fallbacksInG3.length, 5);
  assert.equal(shift.concentrationG1.share, 1);
});

test('listTeamsWithCounts ranks teams by games played', () => {
  const list = listTeamsWithCounts(games, teams);
  assert.ok(list.length > 50);
  assert.equal(list[0].games >= list[1].games, true);
  assert.ok(list.some((t) => t.name === 'Cloud9'));
});

test('real data: T1 2026 profile adds up', () => {
  const t1 = teams.indexOf('T1');
  assert.ok(t1 >= 0);
  const prof = computeProfile(games, t1, { season: '2026' }, tournaments);
  assert.ok(prof.sample.games > 100);
  const sumPickCounts = prof.picks.reduce((s, c) => s + c.picks, 0);
  assert.equal(sumPickCounts, prof.sample.games * 5);
  const sumBanCounts = prof.bans.reduce((s, c) => s + c.banCount, 0);
  assert.equal(sumBanCounts, prof.persp.reduce((s, p) => s + p.bans.length, 0));
  for (const c of prof.picks) assert.ok(c.wins <= c.picks && c.winRate <= 1 && c.picks <= prof.sample.games);
  const gn = prof.gameNos.reduce((s, r) => s + r.games, 0);
  assert.equal(gn, prof.sample.games);
  const shift = fearlessShift(games, t1, { season: '2026' }, tournaments);
  assert.equal(shift.g1.games + shift.g2.games + shift.g3.games, prof.sample.games);
  assert.ok(shift.g3.games > 10);
  const cards = buildInsights(prof, shift, { nameOfChampion: champName });
  assert.ok(cards.length >= 5);
  for (const card of cards) {
    assert.ok(card.title && card.body && card.evidence.length >= 2);
  }
  const plan = buildCounterPlan(prof, shift, { nameOfChampion: champName });
  assert.ok(plan.length >= 3);
});

test('win-probability model: logit, probability and pick impact', () => {
  assert.equal(sigmoid(0), 0.5);
  assert.ok(Math.abs(sigmoid(2) + sigmoid(-2) - 1) < 1e-12);
  const empty = { blueTeamIdx: null, redTeamIdx: null, bluePicks: [], redPicks: [] };
  const base = draftLogit(model, empty);
  assert.equal(base, model.intercept);
  const strongIdx = model.weights.indexOf(Math.max(...model.weights));
  const weakIdx = model.weights.indexOf(Math.min(...model.weights));
  // picking the strongest champion for blue raises blue's logit by w
  const afterBlue = draftLogit(model, { ...empty, bluePicks: [strongIdx] });
  assert.ok(Math.abs(afterBlue - base - model.weights[strongIdx]) < 1e-9);
  const afterRed = draftLogit(model, { ...empty, redPicks: [strongIdx] });
  assert.ok(Math.abs(afterRed - base + model.weights[strongIdx]) < 1e-9);
  assert.ok(blueWinProbability(model, { ...empty, bluePicks: [strongIdx] }) > 0.5);
  assert.ok(blueWinProbability(model, { ...empty, redPicks: [strongIdx] }) < 0.5);
  // pick impact is positive for the side that gains the stronger champion
  const blueGain = pickImpact(model, empty, strongIdx, 'blue');
  const redGain = pickImpact(model, empty, strongIdx, 'red');
  assert.ok(blueGain > 0);
  assert.ok(redGain > 0); // the strongest champion helps whoever picks it
  const blueGainWeak = pickImpact(model, empty, weakIdx, 'blue');
  assert.ok(blueGainWeak < 0);
  // team ratings shift the probability
  const genG = teams.indexOf('Gen.G');
  const c9 = teams.indexOf('Cloud9');
  const p1 = blueWinProbability(model, { blueTeamIdx: genG, redTeamIdx: c9, bluePicks: [], redPicks: [] });
  const p2 = blueWinProbability(model, { blueTeamIdx: c9, redTeamIdx: genG, bluePicks: [], redPicks: [] });
  assert.ok(p1 > 0.5 && p2 < 0.5);
});
