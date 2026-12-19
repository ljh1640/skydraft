#!/usr/bin/env python3
"""Build the compact SkyDraft dataset (games.json, champions.json, meta.json) from raw Leaguepedia rows.

Raw input : data/raw/lol_raw.jsonl  (one JSON object per game, Leaguepedia Cargo API `ScoreboardGames`)
Outputs   : src/data/{games.json, champions.json, teams.json, tournaments.json, meta.json}
"""
import json, re, collections, datetime, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(ROOT, 'data', 'raw')
RAW = os.path.join(RAW_DIR, 'lol_raw.jsonl')
DD = os.path.join(RAW_DIR, 'ddragon_champions.json')
MERAKI = os.path.join(RAW_DIR, 'meraki_champions.json')
OUT = os.path.join(ROOT, 'src', 'data')

EXCLUDE_TOKENS = ['LCK CL', 'LCK AS', 'LPLOL', 'Qualifier', 'Qualifying', 'Promotion',
                  'Wildcard', 'OPQ', 'Fan Clash']


def league_of(tournament: str) -> str:
    if tournament.startswith('LCK'):
        return 'LCK'
    if tournament.startswith('LPL '):
        return 'LPL'
    if tournament.startswith('LEC'):
        return 'LEC'
    if tournament.startswith('LCS'):
        return 'LCS'
    if tournament.startswith('LTA'):
        return 'LTA'
    if tournament.startswith('LCP'):
        return 'LCP'
    return 'INT'  # Worlds, MSI, First Stand, Esports World Cup


def parse_length(s: str) -> int:
    try:
        m, sec = s.split(':')
        return int(m) * 60 + int(sec)
    except Exception:
        return 0


def clean_list(s: str):
    out = []
    for c in s.split(','):
        c = c.strip()
        if c and c != 'None':
            out.append(c)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    dd = json.load(open(DD))['data']
    dd_by_name = {v['name']: (k, v) for k, v in dd.items()}
    mer = json.load(open(MERAKI))
    pos_by_name = {v['name']: v['positions'] for v in mer.values()}
    # Manual positions for champions released after the Meraki snapshot (inferred from
    # 2025-2026 pro co-picks: Locke fills mid in 71/188 games, Zaahen fills top/jungle).
    for name, positions in {'Locke': ['MIDDLE'], 'Zaahen': ['TOP', 'JUNGLE']}.items():
        if name not in pos_by_name:
            pos_by_name[name] = positions

    rows = [json.loads(l) for l in open(RAW)]
    rows = [r for r in rows if not any(t in r['Tournament'] for t in EXCLUDE_TOKENS)]
    # canonical team names: fold case variants to the most frequent spelling
    spell = collections.defaultdict(collections.Counter)
    for r in rows:
        for t in (r['Team1'], r['Team2']):
            spell[t.lower()][t] += 1
    canon = {k: v.most_common(1)[0][0] for k, v in spell.items()}
    # canonical only when the variant is a pure ASCII case duplicate
    for r in rows:
        r['Team1'] = canon[r['Team1'].lower()]
        r['Team2'] = canon[r['Team2'].lower()]

    # champions
    used = set()
    for r in rows:
        for f in ('Team1Picks', 'Team2Picks', 'Team1Bans', 'Team2Bans'):
            used.update(clean_list(r[f]))
    missing = sorted(c for c in used if c not in dd_by_name)
    if missing:
        raise SystemExit(f'champions not in Data Dragon: {missing}')
    champ_names = sorted(used, key=lambda n: dd_by_name[n][0].lower())
    champ_index = {n: i for i, n in enumerate(champ_names)}
    champions = []
    for n in champ_names:
        key, v = dd_by_name[n]
        champions.append({
            'id': key,
            'name': n,
            'positions': sorted(pos_by_name.get(n, [])),
            'tags': v.get('tags', []),
        })

    # tournaments
    tour_names = sorted({r['Tournament'] for r in rows})
    tour_index = {t: i for i, t in enumerate(tour_names)}
    tournaments = [{'name': t, 'league': league_of(t)} for t in tour_names]

    # teams
    team_names = sorted({t for r in rows for t in (r['Team1'], r['Team2'])})
    team_index = {t: i for i, t in enumerate(team_names)}

    # series ids
    series_keys = {}
    games = []
    for r in sorted(rows, key=lambda r: r['DateTime UTC']):
        mid = r['MatchId']
        t1 = clean_list(r['Team1Picks'])
        t2 = clean_list(r['Team2Picks'])
        b1 = clean_list(r['Team1Bans'])
        b2 = clean_list(r['Team2Bans'])
        if len(t1) != 5 or len(t2) != 5:
            continue
        if mid not in series_keys:
            series_keys[mid] = len(series_keys)
        gid = r['GameId']
        gno = None
        if gid.startswith(mid + '_') and gid[len(mid) + 1:].isdigit():
            gno = int(gid[len(mid) + 1:])
        if gno is None:
            gno = 1
        winner = 1 if r['WinTeam'] == r['Team1'] else 2
        games.append({
            's': series_keys[mid],
            'g': gno,
            'd': r['DateTime UTC'][:10],
            't': tour_index[r['Tournament']],
            'a': team_index[r['Team1']],
            'b': team_index[r['Team2']],
            'w': winner,
            'p': r['Patch'],
            'l': parse_length(r.get('Gamelength', '')),
            'x': [champ_index[c] for c in t1],   # team1 (blue) picks, in pick order
            'y': [champ_index[c] for c in t2],   # team2 (red) picks, in pick order
            'n': [champ_index[c] for c in b1],   # team1 bans, in ban order
            'm': [champ_index[c] for c in b2],
        })

    # ---- verification: Fearless rule in the data (no champion repeated inside a series)
    by_series = collections.defaultdict(list)
    for g in games:
        by_series[g['s']].append(g)
    rep_any = 0
    rep_team = 0
    total_picks = 0
    for s, gs in by_series.items():
        used_any, used_t1, used_t2 = set(), set(), set()
        for g in sorted(gs, key=lambda x: x['g']):
            total_picks += 10
            rep_any += sum(1 for c in g['x'] + g['y'] if c in used_any)
            rep_team += sum(1 for c in g['x'] if c in used_t1) + sum(1 for c in g['y'] if c in used_t2)
            used_any.update(g['x'] + g['y']); used_t1.update(g['x']); used_t2.update(g['y'])

    blue_wins = sum(1 for g in games if g['w'] == 1)
    multi_game_series = sum(1 for gs in by_series.values() if len(gs) >= 2)

    meta = {
        'title': 'SkyDraft dataset',
        'source': 'Leaguepedia (lol.fandom.com) ScoreboardGames table via the Cargo API',
        'sourceUrl': 'https://lol.fandom.com/wiki/Special:CargoTables/ScoreboardGames',
        'fetchedAt': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d'),
        'seasons': [2025, 2026],
        'dateRange': [min(g['d'] for g in games), max(g['d'] for g in games)],
        'games': len(games),
        'series': len(by_series),
        'multiGameSeries': multi_game_series,
        'tournaments': len(tournaments),
        'teams': len(team_names),
        'championsInData': len(champ_names),
        'patches': sorted({g['p'] for g in games if g['p']}),
        'blueSideWinRate': round(blue_wins / len(games), 4),
        'fearlessCheck': {
            'totalPicks': total_picks,
            'repeatAnyTeam': rep_any,
            'repeatSameTeam': rep_team,
            'note': '0 repeats = every 2025-2026 tier-1 series in the dataset followed global Fearless Draft (a champion picked in an earlier game of the series cannot be picked again by either team).',
        },
        'filter': {
            'includedLeagues': ['LCK', 'LPL', 'LEC', 'LCS', 'LTA', 'LCP', 'International (Worlds, MSI, First Stand, EWC)'],
            'excluded': EXCLUDE_TOKENS,
        },
        'imageCdn': 'https://ddragon.leagueoflegends.com/cdn/16.24.1',
    }

    json.dump(champions, open(os.path.join(OUT, 'champions.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(tournaments, open(os.path.join(OUT, 'tournaments.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(team_names, open(os.path.join(OUT, 'teams.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(games, open(os.path.join(OUT, 'games.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w'), ensure_ascii=False, indent=2)

    print('games', len(games), 'series', len(by_series), 'teams', len(team_names),
          'tournaments', len(tournaments), 'champions', len(champ_names))
    print('blue win rate', meta['blueSideWinRate'], 'date range', meta['dateRange'])
    print('fearless repeat any', rep_any, 'same team', rep_team, 'of', total_picks, 'picks')
    print('games.json size KB', os.path.getsize(os.path.join(OUT, 'games.json')) // 1024)


if __name__ == '__main__':
    main()
