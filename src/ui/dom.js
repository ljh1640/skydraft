/** Shared DOM/format helpers for the SkyDraft UI. */

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const pct = (x, digits = 0) => `${(x * 100).toFixed(digits)}%`;

export const pctSigned = (x, digits = 1) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(digits)}%`;

export const recordText = (w, l) => `${w}–${l}`;

export const POS_LABELS = Object.freeze({ TOP: 'Top', JUNGLE: 'Jungle', MIDDLE: 'Mid', BOTTOM: 'Bot', SUPPORT: 'Support' });
export const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'SUPPORT'];

export const LEAGUE_LABELS = Object.freeze({
  ALL: 'All leagues',
  LCK: 'LCK',
  LPL: 'LPL',
  LEC: 'LEC',
  LCS: 'LCS',
  LTA: 'LTA',
  LCP: 'LCP',
  INT: 'International',
});

export function posLabel(pos) {
  return (pos || []).map((p) => POS_LABELS[p] || p).join(' / ') || '—';
}

/** Champion portrait with graceful fallback when the CDN image is unavailable. */
export function champIcon(champion, cdn, size = 32, extraClass = '') {
  const initials = esc(champion.name.slice(0, 2).toUpperCase());
  return `<span class="champ-icon ${extraClass}" style="--icon-size:${size}px" aria-hidden="true">` +
    `<img loading="lazy" src="${cdn}/img/champion/${esc(champion.id)}.png" alt="" width="${size}" height="${size}" ` +
    `onerror="this.style.display='none';this.parentElement.classList.add('no-img')">` +
    `<span class="champ-initials">${initials}</span></span>`;
}

export function champName(champion) {
  return `<span class="champ-name">${esc(champion.name)}</span>`;
}

/** Colour class for a win rate pill. */
export function winRateClass(winRate, games) {
  if (!games || games < 3) return 'wr-neutral';
  if (winRate >= 0.55) return 'wr-good';
  if (winRate <= 0.45) return 'wr-bad';
  return 'wr-neutral';
}

export function deltaClass(deltaPp) {
  if (deltaPp > 0.05) return 'delta-pos';
  if (deltaPp < -0.05) return 'delta-neg';
  return 'delta-zero';
}

export function formatDateRange(range) {
  if (!range) return '';
  return `${range[0]} → ${range[1]}`;
}

/** Preserve focus + caret across a full innerHTML re-render. */
export function rerenderPreservingFocus(container, html) {
  const active = document.activeElement;
  const focusId = active && container.contains(active) ? active.id : null;
  let selStart = null;
  let selEnd = null;
  if (focusId && typeof active.selectionStart === 'number') {
    selStart = active.selectionStart;
    selEnd = active.selectionEnd;
  }
  container.innerHTML = html;
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) {
      el.focus();
      if (selStart !== null && typeof el.setSelectionRange === 'function') {
        try {
          el.setSelectionRange(selStart, selEnd);
        } catch {
          /* select elements do not support setSelectionRange */
        }
      }
    }
  }
}

export function optionsHtml(values, selected) {
  return values.map(([value, label]) => `<option value="${esc(value)}"${String(value) === String(selected) ? ' selected' : ''}>${esc(label)}</option>`).join('');
}
