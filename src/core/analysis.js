/**
 * SkyDraft core — opponent scouting analysis over the tier-1 2025–2026 draft dataset.
 * All functions are pure and work on the plain objects from src/data/*.json.
 */

export const GAME_NO_KEYS = ['1', '2', '3+'];

export function gameNoKey(g) {
  return g >= 3 ? '3+' : String(g);
}

/**
 * Filter the games in which `teamIdx` played and return them from that team's perspective.
 * @param {Array} games
 * @param {number} teamIdx
 * @param {{league?:string, season?:string|number, side?:string, gameNo?:string, patch?:string}} filters
 * @param {Array<{name:string, league:string}>} tournaments
 */
export function teamPerspectives(games, teamIdx, filters = {}, tournaments = []) {
  const { league = 'ALL', season = 'ALL', side = 'ALL', gameNo = 'ALL', patch = 'ALL' } = filters;
  const out = [];
  for (const g of games) {
    let mySide;
    if (g.a === teamIdx) mySide = 'blue';
    else if (g.b === teamIdx) mySide = 'red';
    else continue;
    if (league !== 'ALL' && tournaments[g.t]?.league !== league) continue;
    if (season !== 'ALL' && String(season) !== g.d.slice(0, 4)) continue;
    if (patch !== 'ALL' && patch !== g.p) continue;
    if (side !== 'ALL' && side !== mySide) continue;
    if (gameNo !== 'ALL' && gameNoKey(g.g) !== gameNo) continue;
    const own = mySide === 'blue';
    out.push({
      game: g,
      side: mySide,
      won: g.w === (own ? 1 : 2),
      picks: own ? g.x : g.y,
      bans: own ? g.n : g.m,
      oppPicks: own ? g.y : g.x,
      oppBans: own ? g.m : g.n,
      oppIdx: own ? g.b : g.a,
    });
  }
  return out;
}

function rate(wins, games) {
  return games > 0 ? Math.round((wins / games) * 1000) / 1000 : 0;
}

export function summarizeSample(persp) {
  let wins = 0;
  let blueGames = 0;
  let blueWins = 0;
  let redGames = 0;
  let redWins = 0;
  const series = new Set();
  let minDate = null;
  let maxDate = null;
  for (const p of persp) {
    if (p.won) wins++;
    if (p.side === 'blue') { blueGames++; if (p.won) blueWins++; } else { redGames++; if (p.won) redWins++; }
    series.add(p.game.s);
    if (!minDate || p.game.d < minDate) minDate = p.game.d;
    if (!maxDate || p.game.d > maxDate) maxDate = p.game.d;
  }
  const n = persp.length;
  return {
    games: n,
    wins,
    losses: n - wins,
    winRate: rate(wins, n),
    series: series.size,
    dateRange: n ? [minDate, maxDate] : null,
    blue: { games: blueGames, wins: blueWins, winRate: rate(blueWins, blueGames) },
    red: { games: redGames, wins: redWins, winRate: rate(redWins, redGames) },
  };
}

export function byGameNumber(persp) {
  const acc = { '1': { games: 0, wins: 0 }, '2': { games: 0, wins: 0 }, '3+': { games: 0, wins: 0 } };
  for (const p of persp) {
    const k = gameNoKey(p.game.g);
    acc[k].games++;
    if (p.won) acc[k].wins++;
  }
  return GAME_NO_KEYS.map((key) => ({ key, games: acc[key].games, wins: acc[key].wins, winRate: rate(acc[key].wins, acc[key].games) }));
}

/**
 * Full opponent profile: sample summary, per-game-number splits and per-champion pick/ban stats.
 * `champions` is sorted by presence, then picks, then bans, then champion index.
 */
export function computeProfile(games, teamIdx, filters = {}, tournaments = []) {
  const persp = teamPerspectives(games, teamIdx, filters, tournaments);
  const sample = summarizeSample(persp);
  const gameNos = byGameNumber(persp);
  const cham = new Map();
  const entry = (c) => {
    if (!cham.has(c)) {
      cham.set(c, {
        champ: c,
        picks: 0,
        wins: 0,
        firstPicks: 0,
        slots: [0, 0, 0, 0, 0],
        byGameNo: { '1': { picks: 0, games: 0, wins: 0 }, '2': { picks: 0, games: 0, wins: 0 }, '3+': { picks: 0, games: 0, wins: 0 } },
        banCount: 0,
        firstBans: 0,
        phase1Bans: 0,
        presenceCount: 0,
      });
    }
    return cham.get(c);
  };
  const sampleByGameNo = Object.fromEntries(gameNos.map((r) => [r.key, r]));
  for (const p of persp) {
    const k = gameNoKey(p.game.g);
    const seen = new Set();
    p.picks.forEach((c, slot) => {
      const e = entry(c);
      e.picks++;
      if (p.won) e.wins++;
      if (slot === 0) e.firstPicks++;
      e.slots[slot]++;
      e.byGameNo[k].picks++;
      if (p.won) e.byGameNo[k].wins++;
      seen.add(c);
    });
    p.bans.forEach((c, idx) => {
      const e = entry(c);
      e.banCount++;
      if (idx === 0) e.firstBans++;
      if (idx < 3) e.phase1Bans++;
      seen.add(c);
    });
    for (const c of seen) entry(c).presenceCount++;
  }
  // add per-game-number sample sizes to each champion's byGameNo
  const champions = [...cham.values()]
    .map((e) => {
      for (const k of GAME_NO_KEYS) e.byGameNo[k].games = sampleByGameNo[k].games;
      return {
        ...e,
        share: rate(e.picks, sample.games),
        winRate: rate(e.wins, e.picks),
        firstPickShare: rate(e.firstPicks, sample.games),
        banShare: rate(e.banCount, sample.games),
        presenceShare: rate(e.presenceCount, sample.games),
        byGameNo: Object.fromEntries(
          GAME_NO_KEYS.map((k) => [
            k,
            {
              picks: e.byGameNo[k].picks,
              games: e.byGameNo[k].games,
              wins: e.byGameNo[k].wins,
              share: rate(e.byGameNo[k].picks, e.byGameNo[k].games),
              winRate: rate(e.byGameNo[k].wins, e.byGameNo[k].picks),
            },
          ])
        ),
      };
    })
    .sort((a, b) => b.presenceCount - a.presenceCount || b.picks - a.picks || b.banCount - a.banCount || a.champ - b.champ);

  const picks = champions.filter((c) => c.picks > 0).sort((a, b) => b.picks - a.picks || b.wins - a.wins || a.champ - b.champ);
  const bans = champions.filter((c) => c.banCount > 0).sort((a, b) => b.banCount - a.banCount || b.firstBans - a.firstBans || a.champ - b.champ);

  return {
    teamIdx,
    filters: { ...filters },
    persp,
    sample,
    gameNos,
    champions,
    championMap: Object.fromEntries(champions.map((c) => [c.champ, c])),
    picks,
    bans,
  };
}

/**
 * Win-rate split for one champion: when the team picked it, when the opponent picked it,
 * when it was banned, and when it was on the board but not used by the team.
 */
export function championSplit(persp, champ) {
  const buckets = {
    picked: { games: 0, wins: 0 },
    oppPicked: { games: 0, wins: 0 },
    banned: { games: 0, wins: 0 },
    onBoard: { games: 0, wins: 0 },
  };
  for (const p of persp) {
    let key;
    if (p.picks.includes(champ)) key = 'picked';
    else if (p.oppPicks.includes(champ)) key = 'oppPicked';
    else if (p.bans.includes(champ) || p.oppBans.includes(champ)) key = 'banned';
    else key = 'onBoard';
    buckets[key].games++;
    if (p.won) buckets[key].wins++;
  }
  const out = {};
  for (const k of Object.keys(buckets)) out[k] = { ...buckets[k], winRate: rate(buckets[k].wins, buckets[k].games) };
  return out;
}

/**
 * Fearless Draft shift: how the team's win rate and champion pool change from Game 1 to Game 3+.
 * Uses all games matching league/season (ignores the side/gameNo filters so the comparison holds).
 */
export function fearlessShift(games, teamIdx, filters = {}, tournaments = []) {
  const base = { league: filters.league || 'ALL', season: filters.season || 'ALL', side: 'ALL', gameNo: 'ALL' };
  const persp = teamPerspectives(games, teamIdx, base, tournaments);
  const seriesMap = new Map();
  for (const p of persp) {
    if (!seriesMap.has(p.game.s)) seriesMap.set(p.game.s, []);
    seriesMap.get(p.game.s).push(p);
  }
  const pickCounts = { '1': new Map(), '2': new Map(), '3+': new Map() };
  const allPicked = new Set();
  const pickedG1G2 = new Set();
  let distinctPerSeries3Plus = [];
  for (const list of seriesMap.values()) {
    list.sort((a, b) => a.game.g - b.game.g);
    const distinct = new Set();
    for (const p of list) {
      const k = gameNoKey(p.game.g);
      for (const c of p.picks) {
        pickCounts[k].set(c, (pickCounts[k].get(c) || 0) + 1);
        allPicked.add(c);
        if (k !== '3+') pickedG1G2.add(c);
        distinct.add(c);
      }
    }
    if (list.length >= 3) distinctPerSeries3Plus.push(distinct.size);
  }
  const g1 = persp.filter((p) => p.game.g === 1);
  const g2 = persp.filter((p) => p.game.g === 2);
  const g3 = persp.filter((p) => p.game.g >= 3);
  const mk = (list) => ({
    games: list.length,
    wins: list.filter((p) => p.won).length,
    winRate: rate(list.filter((p) => p.won).length, list.length),
  });
  const topFrom = (map, gamesInBucket, limit = 6) =>
    [...map.entries()]
      .map(([champ, count]) => ({ champ, count, share: rate(count, gamesInBucket) }))
      .sort((a, b) => b.count - a.count || a.champ - b.champ)
      .slice(0, limit);
  const concentration = (map, gamesInBucket) => {
    const counts = [...map.values()].sort((a, b) => b - a);
    const total = counts.reduce((s, v) => s + v, 0);
    const top5 = counts.slice(0, 5).reduce((s, v) => s + v, 0);
    return { total, top5, share: rate(top5, total), distinct: counts.length, games: gamesInBucket };
  };
  const fallback = [...pickCounts['3+'].entries()]
    .filter(([c]) => !pickedG1G2.has(c))
    .map(([champ, count]) => ({ champ, count }))
    .sort((a, b) => b.count - a.count || a.champ - b.champ);
  return {
    sample: summarizeSample(persp),
    seriesPlayed: seriesMap.size,
    g1: mk(g1),
    g2: mk(g2),
    g3: mk(g3),
    g1Top: topFrom(pickCounts['1'], g1.length),
    g2Top: topFrom(pickCounts['2'], g2.length),
    g3Top: topFrom(pickCounts['3+'], g3.length),
    fallbacksInG3: fallback,
    concentrationG1: concentration(pickCounts['1'], g1.length),
    concentrationG3: concentration(pickCounts['3+'], g3.length),
    distinctPicked: allPicked.size,
    avgDistinctPerSeries: distinctPerSeries3Plus.length
      ? Math.round((distinctPerSeries3Plus.reduce((s, v) => s + v, 0) / distinctPerSeries3Plus.length) * 10) / 10
      : null,
    seriesWith3Plus: distinctPerSeries3Plus.length,
  };
}

/**
 * List of opponents available in the dataset with their tier-1 game counts (descending).
 */
export function listTeamsWithCounts(games, teamNames) {
  const counts = new Array(teamNames.length).fill(0);
  for (const g of games) {
    counts[g.a]++;
    counts[g.b]++;
  }
  return teamNames
    .map((name, idx) => ({ idx, name, games: counts[idx] }))
    .filter((t) => t.games > 0)
    .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
}
