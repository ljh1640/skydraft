/** SkyDraft app bootstrap — data loading, state, hash routing and persistence. */
import { renderScout, bindScout } from './ui/scout.js';
import { renderDraft, bindDraft, buildSeriesFromSettings, isSeriesDirty } from './ui/draft.js';
import { renderModel } from './ui/model.js';
import { DRAFT_SEQUENCE } from './core/rules.js';

const STORAGE_KEY = 'skydraft.v1';
const VIEWS = ['scout', 'draft', 'model'];

async function loadJson(file) {
  const url = new URL(`./data/${file}`, import.meta.url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${file} (${res.status})`);
  return res.json();
}

function initialScout(games, teams) {
  const t1 = teams.indexOf('T1');
  return {
    opponentIdx: t1 >= 0 ? t1 : 0,
    league: 'ALL',
    season: '2026',
    side: 'ALL',
    gameNo: 'ALL',
    query: '',
    pos: 'ALL',
    sort: 'picks',
  };
}

function isValidSeries(s) {
  return (
    s && typeof s === 'object' && s.draft && Array.isArray(s.draft.slots) &&
    s.draft.slots.length === DRAFT_SEQUENCE.length && Array.isArray(s.completedGames) &&
    typeof s.draft.cursor === 'number' && typeof s.blueName === 'string' && typeof s.redName === 'string'
  );
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function boot() {
  const bootEl = document.getElementById('boot');
  const bootMsg = document.getElementById('boot-msg');
  Promise.all([loadJson('games.json'), loadJson('champions.json'), loadJson('teams.json'), loadJson('tournaments.json'), loadJson('model.json'), loadJson('meta.json')])
    .then(([games, champions, teams, tournaments, model, meta]) => {
      const data = { games, champions, teams, tournaments, model, meta };
      const saved = loadSaved();
      const c9Idx = teams.indexOf('Cloud9');

      const state = {
        view: VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'scout',
        scout: { ...initialScout(games, teams), ...(saved?.scout || {}) },
        draft: {
          opponentIdx: saved?.draft?.opponentIdx ?? (teams.indexOf('T1') >= 0 ? teams.indexOf('T1') : 0),
          c9Side: saved?.draft?.c9Side === 'red' ? 'red' : 'blue',
          format: saved?.draft?.format === 'bo3' ? 'bo3' : 'bo5',
          ruleSet: ['global', 'perTeam', 'none'].includes(saved?.draft?.ruleSet) ? saved.draft.ruleSet : 'global',
          picker: { query: '', pos: 'ALL', sort: 'opp' },
          series: null,
        },
      };
      // validate saved opponent (must exist and must not be Cloud9)
      if (!Number.isInteger(state.draft.opponentIdx) || !teams[state.draft.opponentIdx] || state.draft.opponentIdx === c9Idx) {
        state.draft.opponentIdx = teams.indexOf('T1') >= 0 ? teams.indexOf('T1') : (c9Idx === 0 ? 1 : 0);
      }
      if (!Number.isInteger(state.scout.opponentIdx) || !teams[state.scout.opponentIdx]) {
        state.scout.opponentIdx = state.draft.opponentIdx;
      }
      if (saved?.draft?.series && isValidSeries(saved.draft.series)) {
        state.draft.series = saved.draft.series;
        // keep the draft settings in sync with the restored series
        const s = state.draft.series;
        state.draft.c9Side = s.blueName === 'Cloud9' ? 'blue' : 'red';
        state.draft.format = s.format === 'bo3' ? 'bo3' : 'bo5';
        state.draft.ruleSet = ['global', 'perTeam', 'none'].includes(s.ruleSet) ? s.ruleSet : 'global';
        const oppName = state.draft.c9Side === 'blue' ? s.redName : s.blueName;
        const opp = teams.indexOf(oppName);
        if (opp >= 0 && opp !== c9Idx) state.draft.opponentIdx = opp;
      } else {
        state.draft.series = buildSeriesFromSettings(state.draft, teams);
      }

      const scoutRoot = document.getElementById('view-scout');
      const draftRoot = document.getElementById('view-draft');
      const modelRoot = document.getElementById('view-model');
      const navLinks = [...document.querySelectorAll('[data-nav]')];

      const ctx = {
        state,
        data,
        cdn: meta.imageCdn,
        save() {
          try {
            localStorage.setItem(
              STORAGE_KEY,
              JSON.stringify({ scout: state.scout, draft: { opponentIdx: state.draft.opponentIdx, c9Side: state.draft.c9Side, format: state.draft.format, ruleSet: state.draft.ruleSet, series: state.draft.series } })
            );
          } catch {
            /* storage may be unavailable (private mode) — the app still works in memory */
          }
        },
        toast(message) {
          const el = document.getElementById('toast');
          if (!el) return;
          el.textContent = message;
          el.classList.add('show');
          clearTimeout(el._timer);
          el._timer = setTimeout(() => el.classList.remove('show'), 2600);
        },
        confirm(message) {
          return window.confirm(message);
        },
        openDraft(teamIdx) {
          const d = state.draft;
          if (d.opponentIdx !== teamIdx) {
            if (isSeriesDirty(d.series) && !window.confirm('Open the Draft Room for this opponent? Your current series progress will be cleared.')) return;
            d.opponentIdx = teamIdx;
            d.series = buildSeriesFromSettings(d, teams);
            ctx.save();
          }
          location.hash = '#draft';
        },
        render,
      };

      function render() {
        const view = state.view;
        scoutRoot.hidden = view !== 'scout';
        draftRoot.hidden = view !== 'draft';
        modelRoot.hidden = view !== 'model';
        for (const a of navLinks) a.classList.toggle('active', a.dataset.nav === view);
        if (view === 'scout') renderScout(scoutRoot, ctx);
        else if (view === 'draft') renderDraft(draftRoot, ctx);
        else renderModel(modelRoot, ctx);
        document.body.dataset.view = view;
      }

      bindScout(scoutRoot, ctx);
      bindDraft(draftRoot, ctx);
      window.addEventListener('hashchange', () => {
        const v = location.hash.slice(1);
        if (VIEWS.includes(v)) {
          state.view = v;
          render();
          window.scrollTo({ top: 0 });
        }
      });
      render();
      bootEl?.remove();

      // expose a tiny debug handle for the browser console / smoke tests
      window.__skydraft = { state, data, ctx };
    })
    .catch((err) => {
      console.error(err);
      if (bootMsg) {
        bootMsg.innerHTML = `Could not load the dataset.<br><span class="muted">${String(err.message || err)}</span><br><span class="muted">If you opened this file directly, serve it over HTTP instead (e.g. <code>python3 -m http.server</code>).</span>`;
      }
      bootEl?.classList.add('boot-error');
    });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
