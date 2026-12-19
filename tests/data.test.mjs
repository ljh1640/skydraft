import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data');
const load = (f) => JSON.parse(readFileSync(join(DATA, f), 'utf8'));

const games = load('games.json');
const champions = load('champions.json');
const teams = load('teams.json');
const tournaments = load('tournaments.json');
const meta = load('meta.json');
const model = load('model.json');

test('dataset: tier-1 2025–2026 games, consistent with meta', () => {
  assert.equal(games.length, 4936);
  assert.equal(meta.games, games.length);
  assert.equal(meta.series, 1959);
  assert.equal(meta.championsInData, 164);
  assert.equal(champions.length, 164);
  assert.equal(meta.teams, teams.length);
  assert.equal(meta.tournaments, tournaments.length);
  assert.equal(meta.seasons.length, 2);
  assert.match(meta.dateRange[0], /^2025-01-12$/);
  assert.match(meta.dateRange[1], /^2026-11-14$/);
  assert.equal(meta.fearlessCheck.repeatAnyTeam, 0);
  assert.equal(meta.fearlessCheck.totalPicks, games.length * 10);
});

test('dataset: every game is a valid draft (5 picks per team, no champion used twice, indices in range)', () => {
  for (const g of games) {
    assert.equal(g.x.length, 5, `game ${g.s}/${g.g} blue picks`);
    assert.equal(g.y.length, 5, `game ${g.s}/${g.g} red picks`);
    assert.ok(g.n.length <= 5 && g.m.length <= 5);
    const all = [...g.x, ...g.y, ...g.n, ...g.m];
    assert.equal(new Set(all).size, all.length, `duplicate champion in game ${g.s}/${g.g}`);
    for (const c of all) assert.ok(Number.isInteger(c) && c >= 0 && c < champions.length);
    assert.ok(g.a !== g.b && g.w === 1 || g.w === 2);
    assert.ok(g.g >= 1 && g.g <= 5);
    assert.ok(g.d.startsWith('2025') || g.d.startsWith('2026'));
    assert.ok(tournaments[g.t]);
    assert.ok(teams[g.a] && teams[g.b]);
  }
});

test('dataset: series are globally Fearless — no champion is picked twice inside a series', () => {
  const bySeries = new Map();
  for (const g of games) {
    if (!bySeries.has(g.s)) bySeries.set(g.s, []);
    bySeries.get(g.s).push(g);
  }
  assert.equal(bySeries.size, 1959);
  let repeats = 0;
  for (const list of bySeries.values()) {
    const seen = new Set();
    for (const g of list.sort((a, b) => a.g - b.g)) {
      for (const c of [...g.x, ...g.y]) {
        if (seen.has(c)) repeats++;
        seen.add(c);
      }
    }
  }
  assert.equal(repeats, 0);
});

test('champions: Data Dragon ids, positions and classes are present', () => {
  const byName = new Map(champions.map((c) => [c.name, c]));
  assert.ok(byName.has('Yunara'));
  assert.ok(byName.has('Ambessa'));
  assert.deepEqual(byName.get('Ahri').positions, ['MIDDLE']);
  assert.ok(byName.get('Ahri').tags.includes('Mage'));
  for (const c of champions) {
    assert.ok(c.id && c.name && Array.isArray(c.positions) && Array.isArray(c.tags));
  }
});

test('model: weights align with the champion and team tables and metrics are sane', () => {
  assert.equal(model.weights.length, champions.length);
  assert.equal(model.teamWeights.length, teams.length);
  assert.ok(Number.isFinite(model.intercept));
  assert.ok(model.temporalHoldout.accuracy > model.temporalHoldout.baselineAccuracy);
  assert.ok(model.temporalHoldout.logLoss < model.temporalHoldout.baselineLogLoss);
  assert.ok(model.intercept > 0, 'blue side advantage expected in the intercept');
  // blue-side win rate in the dataset
  const blueWins = games.filter((g) => g.w === 1).length;
  assert.ok(Math.abs(blueWins / games.length - meta.blueSideWinRate) < 5e-5);
  assert.equal(model.calibration.reduce((s, b) => s + b.n, 0), model.temporalHoldout.testGames);
});
