/** Small, dependency-free chart primitives rendered as HTML/SVG strings. */
import { esc, pct, winRateClass } from './dom.js';

/**
 * Horizontal bar row used by the pick / ban boards.
 * item: { champ: championObject, ratio: 0..1, valueText, metaText, pillText, pillClass }
 */
export function barRow(item, cdn, iconFn) {
  const width = Math.max(2, Math.round(item.ratio * 100));
  return `
    <li class="bar-row">
      ${iconFn(item.champ, cdn, 34)}
      <div class="bar-main">
        <div class="bar-top">
          <span class="bar-name">${esc(item.champ.name)}</span>
          <span class="bar-value">${esc(item.valueText)}</span>
        </div>
        <div class="bar-track"><span class="bar-fill" style="width:${width}%"></span></div>
      </div>
      <div class="bar-side">
        <span class="pill ${item.pillClass}">${esc(item.pillText)}</span>
        <span class="bar-meta">${esc(item.metaText)}</span>
      </div>
    </li>`;
}

/** Three-column win-rate chart for Game 1 / Game 2 / Game 3+. */
export function gameNoColumns(rows) {
  const maxGames = Math.max(1, ...rows.map((r) => r.games));
  return `
    <div class="gno-chart">
      ${rows
        .map((r) => {
          const height = r.games ? Math.max(6, Math.round(r.winRate * 100)) : 0;
          const opacity = r.games ? 0.35 + 0.65 * (r.games / maxGames) : 0.15;
          return `
          <div class="gno-col ${r.games ? '' : 'empty'}">
            <div class="gno-pct">${r.games ? pct(r.winRate) : '—'}</div>
            <div class="gno-track"><span class="gno-fill ${winRateClass(r.winRate, r.games)}" style="height:${height}%;opacity:${opacity}"></span></div>
            <div class="gno-label">${esc(r.key === '3+' ? 'Game 3+' : `Game ${r.key}`)}</div>
            <div class="gno-n">${r.games} games</div>
          </div>`;
        })
        .join('')}
    </div>`;
}

/** Probability bar for the Draft Room (blue vs red). */
export function probBar(blueProb) {
  const bp = Math.round(blueProb * 1000) / 10;
  const rp = Math.round((1 - blueProb) * 1000) / 10;
  return `
    <div class="prob-bar" role="img" aria-label="Blue win probability ${bp} percent, red ${rp} percent">
      <span class="prob-blue" style="width:${bp}%"></span>
      <span class="prob-red" style="width:${rp}%"></span>
    </div>`;
}
