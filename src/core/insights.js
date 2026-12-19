/**
 * SkyDraft core — evidence-first scouting insights and counter-plan text.
 * Every number in a sentence also appears in the card's evidence chips.
 */
import { championSplit } from './analysis.js';

export const pct = (x) => `${Math.round(x * 100)}%`;
export const record = (w, l) => `${w}–${l}`;

export function buildInsights(profile, shift, { nameOfChampion }) {
  const cards = [];
  const { sample } = profile;
  if (!sample.games) return cards;

  const nm = nameOfChampion;

  // 1) Their most-picked champion and how they do without it
  const topPick = profile.picks[0];
  if (topPick) {
    const split = championSplit(profile.persp, topPick.champ);
    const banned = split.banned;
    const picked = split.picked;
    let body = `Picked in ${topPick.picks} of ${sample.games} games (${pct(topPick.share)}); ${record(picked.wins, picked.games - picked.wins)} (${pct(picked.winRate)}) when they get it. `;
    if (banned.games >= 3) {
      body += `In the ${banned.games} games where it was banned, they went ${record(banned.wins, banned.games - banned.wins)} (${pct(banned.winRate)}).`;
    } else if (split.onBoard.games >= 3) {
      body += `When it was on the board but not picked, they went ${record(split.onBoard.wins, split.onBoard.games - split.onBoard.wins)} (${pct(split.onBoard.winRate)}).`;
    }
    cards.push({
      id: 'top-pick',
      kicker: 'PICK PRIORITY',
      title: `${nm(topPick.champ)} is their most-picked champion`,
      body,
      evidence: [`${topPick.picks}/${sample.games} picks · ${pct(topPick.share)}`, `${record(topPick.wins, topPick.picks - topPick.wins)} with it · ${pct(topPick.winRate)}`],
      tone: 'danger',
    });
  }

  // 2) Default first pick
  const firstPick = [...profile.picks].filter((p) => p.firstPicks > 0).sort((a, b) => b.firstPicks - a.firstPicks || b.firstPickShare - a.firstPickShare || a.champ - b.champ)[0];
  if (firstPick) {
    cards.push({
      id: 'first-pick',
      kicker: 'FIRST-PICK TELL',
      title: `${nm(firstPick.champ)} is their default first pick`,
      body: `They open the draft on ${nm(firstPick.champ)} in ${firstPick.firstPicks} of ${sample.games} games (${pct(firstPick.firstPickShare)}) and are ${record(firstPick.wins, firstPick.picks - firstPick.wins)} (${pct(firstPick.winRate)}) when they lock it.`,
      evidence: [`${firstPick.firstPicks}/${sample.games} first picks`, `${record(firstPick.wins, firstPick.picks - firstPick.wins)} with ${nm(firstPick.champ)}`],
      tone: 'info',
    });
  }

  // 3) Their ban map
  const topBans = profile.bans.slice(0, 3);
  if (topBans.length) {
    const b1 = topBans[0];
    const rest = topBans.slice(1).map((b) => `${nm(b.champ)} ${b.banCount} (${pct(b.banShare)})`).join(' · ');
    cards.push({
      id: 'ban-map',
      kicker: 'BAN MAP',
      title: `${nm(b1.champ)} is the ban they reach for first`,
      body: `${b1.banCount} of ${sample.games} games (${pct(b1.banShare)}), ${b1.phase1Bans} of them in the first ban phase.${rest ? ` Next: ${rest}.` : ''}`,
      evidence: [`${b1.banCount}/${sample.games} bans`, `${b1.firstBans} as first ban`, `${b1.phase1Bans} in phase 1`],
      tone: 'info',
    });
  }

  // 4) Fearless shift (Game 1 → Game 3+)
  if (shift && shift.g3.games >= 3) {
    const delta = shift.g3.winRate - shift.g1.winRate;
    const g1Names = shift.g1Top.slice(0, 3).map((x) => nm(x.champ)).join(', ');
    const g3Names = shift.g3Top.slice(0, 3).map((x) => nm(x.champ)).join(', ');
    cards.push({
      id: 'fearless-shift',
      kicker: 'FEARLESS SHIFT',
      title: `Game 3+ form: ${pct(shift.g1.winRate)} in Game 1 → ${pct(shift.g3.winRate)} in Game 3+`,
      body: `Game 1 ${record(shift.g1.wins, shift.g1.games - shift.g1.wins)} (${pct(shift.g1.winRate)}, ${shift.g1.games} games) · Game 3+ ${record(shift.g3.wins, shift.g3.games - shift.g3.wins)} (${pct(shift.g3.winRate)}, ${shift.g3.games} games). Their Game 1 pool runs through ${g1Names}; once it is gone they lean on ${g3Names}.${shift.avgDistinctPerSeries ? ` They use ${shift.avgDistinctPerSeries} different champions per series (${shift.seriesWith3Plus} series with 3+ games).` : ''}`,
      evidence: [`G1 ${shift.g1.games} games`, `G3+ ${shift.g3.games} games`, `${delta <= 0 ? '' : '+'}${Math.round(delta * 100)} pts G3+ vs G1`],
      tone: delta <= -0.05 ? 'good' : 'info',
    });
  }

  // 5) Side split
  if (sample.blue.games >= 8 && sample.red.games >= 8) {
    const b = sample.blue;
    const r = sample.red;
    cards.push({
      id: 'side-split',
      kicker: 'SIDE SPLIT',
      title: `Blue side ${pct(b.winRate)} · Red side ${pct(r.winRate)}`,
      body: `Blue: ${record(b.wins, b.games - b.wins)} in ${b.games} games. Red: ${record(r.wins, r.games - r.wins)} in ${r.games} games.`,
      evidence: [`blue ${b.games} games`, `red ${r.games} games`],
      tone: 'info',
    });
  }

  // 6) Pool depth
  if (shift) {
    cards.push({
      id: 'pool-depth',
      kicker: 'CHAMPION POOL',
      title: `${shift.distinctPicked} different champions picked in ${sample.games} games`,
      body: `Their top 5 picks are ${pct(shift.concentrationG1.share)} of all Game 1 picks and ${pct(shift.concentrationG3.share)} of Game 3+ picks. ${shift.fallbacksInG3.length} champion${shift.fallbacksInG3.length === 1 ? '' : 's'} appear in Game 3+ that they never picked in Game 1 or 2.`,
      evidence: [`${shift.distinctPicked} distinct picks`, `top-5 share G1 ${pct(shift.concentrationG1.share)}`, `top-5 share G3+ ${pct(shift.concentrationG3.share)}`],
      tone: 'info',
    });
  }

  return cards;
}

/**
 * Short "how to play the draft against them" checklist derived from the same numbers.
 */
export function buildCounterPlan(profile, shift, { nameOfChampion }) {
  const nm = nameOfChampion;
  const { sample } = profile;
  const plan = [];
  if (!sample.games) return plan;
  const topPick = profile.picks[0];
  const firstPick = [...profile.picks].filter((p) => p.firstPicks > 0).sort((a, b) => b.firstPicks - a.firstPicks)[0];
  if (firstPick) {
    plan.push({
      label: 'Ban phase 1',
      text: `Take ${nm(firstPick.champ)} off the board — it is their first pick in ${firstPick.firstPicks}/${sample.games} games (${pct(firstPick.firstPickShare)}).`,
    });
  }
  if (topPick && topPick.champ !== firstPick?.champ) {
    plan.push({
      label: 'Pick phase 1',
      text: `Do not leave ${nm(topPick.champ)} on the table: ${topPick.picks} picks, ${pct(topPick.winRate)} win rate with it.`,
    });
  }
  const topBan = profile.bans[0];
  if (topBan) {
    plan.push({
      label: 'Predict their ban',
      text: `They ban ${nm(topBan.champ)} in ${pct(topBan.banShare)} of games — plan a second option for that role.`,
    });
  }
  if (shift && shift.g3.games >= 3 && shift.g3Top.length) {
    const g3 = shift.g3Top[0];
    const g1 = shift.g1Top[0];
    plan.push({
      label: 'Game 2+ (Fearless)',
      text: g1 && g3
        ? `With ${nm(g1.champ)} locked out by Fearless, expect ${nm(g3.champ)} (${g3.count} Game 3+ picks) as the replacement. Game 3+ record: ${record(shift.g3.wins, shift.g3.games - shift.g3.wins)} (${pct(shift.g3.winRate)}).`
        : `Game 3+ record: ${record(shift.g3.wins, shift.g3.games - shift.g3.wins)} (${pct(shift.g3.winRate)}).`,
    });
  }
  return plan;
}
