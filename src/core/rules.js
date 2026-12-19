/**
 * SkyDraft core — LoL pro draft rules, Fearless Draft state machine and series tracking.
 * Pure, dependency-free ES module (runs in the browser and in Node's test runner).
 */

/** Standard pro draft order (20 steps): 6 first-phase bans, 6 picks, 4 second-phase bans, 4 picks. */
const RAW_SEQUENCE = [
  // Phase 1 bans — alternating, blue starts
  ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'],
  // Phase 1 picks — blue first pick, red responds twice, blue answers twice, red closes
  ['blue', 'pick'], ['red', 'pick'], ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick'],
  // Phase 2 bans — red starts
  ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'],
  // Phase 2 picks — red starts, blue double-picks, red closes
  ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick'],
];

export const DRAFT_SEQUENCE = Object.freeze(
  RAW_SEQUENCE.map(([team, action], slot) => {
    let teamIndex = 0;
    for (let i = 0; i < slot; i++) {
      if (RAW_SEQUENCE[i][0] === team && RAW_SEQUENCE[i][1] === action) teamIndex++;
    }
    return Object.freeze({
      slot,
      team,
      action,
      phase: slot < 12 ? 1 : 2,
      teamPickIndex: action === 'pick' ? teamIndex : -1,
      teamBanIndex: action === 'ban' ? teamIndex : -1,
    });
  })
);

export const RULE_SETS = Object.freeze({
  global: {
    id: 'global',
    label: 'Global Fearless',
    short: 'Fearless',
    description:
      'A champion picked in an earlier game of the series cannot be picked again by either team. ' +
      'This is the rule used across LCK, LPL, LEC, LCS and international events in 2025–2026.',
  },
  perTeam: {
    id: 'perTeam',
    label: 'Per-team Fearless',
    short: 'Per-team',
    description:
      'A champion picked by a team cannot be picked again by that same team in the series; the opponent may still pick it.',
  },
  none: {
    id: 'none',
    label: 'No Fearless',
    short: 'Standard',
    description: 'Standard draft — no series-wide restrictions.',
  },
});

export const SERIES_FORMATS = Object.freeze({
  bo3: { id: 'bo3', label: 'Best of 3', gamesToWin: 2, maxGames: 3 },
  bo5: { id: 'bo5', label: 'Best of 5', gamesToWin: 3, maxGames: 5 },
});

/** Create a fresh draft state for one game. */
export function createDraftState({ ruleSet = 'global', gameNo = 1, blueName = 'Blue', redName = 'Red' } = {}) {
  if (!RULE_SETS[ruleSet]) throw new Error(`Unknown rule set: ${ruleSet}`);
  return {
    ruleSet,
    gameNo,
    blueName,
    redName,
    slots: Array(DRAFT_SEQUENCE.length).fill(null),
    cursor: 0,
  };
}

/** True when all 20 slots are filled. */
export function isDraftComplete(state) {
  return state.cursor >= DRAFT_SEQUENCE.length;
}

/** The step on the clock (or null when the draft is complete). */
export function currentStep(state) {
  if (isDraftComplete(state)) return null;
  return DRAFT_SEQUENCE[state.cursor];
}

/** Derived picks/bans for both teams, in order. */
export function draftSummary(state) {
  const bluePicks = [];
  const redPicks = [];
  const blueBans = [];
  const redBans = [];
  for (const step of DRAFT_SEQUENCE) {
    const champ = state.slots[step.slot];
    if (champ === null || champ === undefined) continue;
    if (step.action === 'pick') (step.team === 'blue' ? bluePicks : redPicks).push(champ);
    else (step.team === 'blue' ? blueBans : redBans).push(champ);
  }
  return { bluePicks, redPicks, blueBans, redBans };
}

/** Set of all champions used (pick or ban) in the current game. */
export function usedInGame(state) {
  return new Set(state.slots.filter((c) => c !== null && c !== undefined));
}

/**
 * Fearless locks carried into a game from all previously completed games of the series.
 * @param {Array<{bluePicks:number[], redPicks:number[]}>} completedGames
 * @param {'global'|'perTeam'|'none'} ruleSet
 * @returns {{any:number[], blue:number[], red:number[]}} sorted unique champion indices
 */
export function computeFearlessLocks(completedGames, ruleSet) {
  const any = new Set();
  const blue = new Set();
  const red = new Set();
  if (ruleSet === 'none' || !completedGames) return { any: [], blue: [], red: [] };
  for (const g of completedGames) {
    for (const c of g.bluePicks || []) {
      any.add(c);
      blue.add(c);
    }
    for (const c of g.redPicks || []) {
      any.add(c);
      red.add(c);
    }
  }
  if (ruleSet === 'perTeam') return { any: [], blue: [...blue].sort((a, b) => a - b), red: [...red].sort((a, b) => a - b) };
  return { any: [...any].sort((a, b) => a - b), blue: [], red: [] };
}

/**
 * Why a champion cannot be picked right now, or null when it is available.
 * @returns {null|{code:'picked'|'banned'|'fearless', label:string}}
 */
export function unavailableReason(state, locks, champion) {
  const step = currentStep(state);
  const summary = draftSummary(state);
  if (summary.bluePicks.includes(champion) || summary.redPicks.includes(champion)) {
    return { code: 'picked', label: 'Already picked' };
  }
  if (summary.blueBans.includes(champion) || summary.redBans.includes(champion)) {
    return { code: 'banned', label: 'Already banned' };
  }
  if (locks && state.ruleSet !== 'none') {
    if (state.ruleSet === 'global' && locks.any?.includes(champion)) {
      return { code: 'fearless', label: 'Fearless — picked earlier in the series' };
    }
    if (state.ruleSet === 'perTeam' && step) {
      if (step.team === 'blue' && locks.blue?.includes(champion)) {
        return { code: 'fearless', label: `${state.blueName} already picked this champion in the series` };
      }
      if (step.team === 'red' && locks.red?.includes(champion)) {
        return { code: 'fearless', label: `${state.redName} already picked this champion in the series` };
      }
    }
  }
  return null;
}

export function isAvailable(state, locks, champion) {
  return unavailableReason(state, locks, champion) === null;
}

/**
 * Apply the current step's pick or ban. Returns a new state (does not mutate the input).
 * Throws when the draft is complete or the champion is unavailable.
 */
export function applyChampion(state, champion, locks) {
  if (isDraftComplete(state)) throw new Error('Draft is already complete');
  if (!Number.isInteger(champion) || champion < 0) throw new Error('Invalid champion index');
  const reason = unavailableReason(state, locks, champion);
  if (reason) throw new Error(`Champion unavailable: ${reason.label}`);
  const slots = state.slots.slice();
  slots[state.cursor] = champion;
  return { ...state, slots, cursor: state.cursor + 1 };
}

/** Undo the last step. Returns a new state. */
export function undoChampion(state) {
  if (state.cursor === 0) return state;
  const slots = state.slots.slice();
  slots[state.cursor - 1] = null;
  return { ...state, slots, cursor: state.cursor - 1 };
}

/** Clear the whole current game draft (same game number, same locks). */
export function clearDraft(state) {
  return { ...state, slots: Array(DRAFT_SEQUENCE.length).fill(null), cursor: 0 };
}

/**
 * Create a new series.
 */
export function createSeries({ ruleSet = 'global', format = 'bo5', blueName = 'Cloud9', redName = 'Opponent' } = {}) {
  if (!SERIES_FORMATS[format]) throw new Error(`Unknown format: ${format}`);
  return {
    version: 1,
    ruleSet,
    format,
    blueName,
    redName,
    createdAt: new Date().toISOString(),
    completedGames: [], // {gameNo, winner:'blue'|'red', bluePicks, redPicks, blueBans, redBans}
    draft: createDraftState({ ruleSet, gameNo: 1, blueName, redName }),
  };
}

export function locksForSeries(series) {
  return computeFearlessLocks(series.completedGames, series.ruleSet);
}

export function nextGameNo(series) {
  return series.completedGames.length + 1;
}

export function seriesScore(series) {
  let blue = 0;
  let red = 0;
  for (const g of series.completedGames) {
    if (g.winner === 'blue') blue++;
    else if (g.winner === 'red') red++;
  }
  return { blue, red };
}

export function isSeriesOver(series) {
  const { gamesToWin } = SERIES_FORMATS[series.format];
  const s = seriesScore(series);
  return s.blue >= gamesToWin || s.red >= gamesToWin || series.completedGames.length >= SERIES_FORMATS[series.format].maxGames;
}

/**
 * Record the current game's winner (requires a complete draft) and open the next game
 * (or close the series when it is decided).
 * Returns a new series object.
 */
export function finishGame(series, winner) {
  if (winner !== 'blue' && winner !== 'red') throw new Error('winner must be blue or red');
  if (!isDraftComplete(series.draft)) throw new Error('Complete the draft before recording the result');
  if (isSeriesOver(series)) return series;
  const s = draftSummary(series.draft);
  const completedGames = [
    ...series.completedGames,
    {
      gameNo: series.draft.gameNo,
      winner,
      bluePicks: s.bluePicks,
      redPicks: s.redPicks,
      blueBans: s.blueBans,
      redBans: s.redBans,
    },
  ];
  const next = { ...series, completedGames };
  if (isSeriesOver(next)) {
    return { ...next, draft: { ...series.draft } };
  }
  const gameNo = completedGames.length + 1;
  return { ...next, draft: createDraftState({ ruleSet: series.ruleSet, gameNo, blueName: series.blueName, redName: series.redName }) };
}

/** Discard the in-progress draft of the current game (previous games are kept). */
export function restartCurrentGame(series) {
  return { ...series, draft: createDraftState({ ruleSet: series.ruleSet, gameNo: series.draft.gameNo, blueName: series.blueName, redName: series.redName }) };
}

/** Change teams / rules / format mid-series: starts a new series with the same names. */
export function applySeriesSettings(series, { ruleSet = series.ruleSet, format = series.format, blueName = series.blueName, redName = series.redName }) {
  return createSeries({ ruleSet, format, blueName, redName });
}

/** Swap sides for the next games — resets the in-progress game but keeps completed results? No: starts fresh. */
export function swapSides(series) {
  return createSeries({ ruleSet: series.ruleSet, format: series.format, blueName: series.redName, redName: series.blueName });
}

/** Text summary of the series for export/copy. */
export function seriesSummaryText(series, nameOfChampion, ruleSetLabel = '') {
  const score = seriesScore(series);
  const lines = [];
  lines.push(`${series.blueName} ${score.blue}–${score.red} ${series.redName} (${SERIES_FORMATS[series.format].label}${ruleSetLabel ? ', ' + ruleSetLabel : ''})`);
  for (const g of series.completedGames) {
    const winName = g.winner === 'blue' ? series.blueName : series.redName;
    lines.push(`Game ${g.gameNo} — ${winName} won`);
    lines.push(`  ${series.blueName} picks: ${g.bluePicks.map(nameOfChampion).join(', ')}  |  bans: ${g.blueBans.map(nameOfChampion).join(', ')}`);
    lines.push(`  ${series.redName} picks: ${g.redPicks.map(nameOfChampion).join(', ')}  |  bans: ${g.redBans.map(nameOfChampion).join(', ')}`);
  }
  return lines.join('\n');
}
