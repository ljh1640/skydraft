#!/usr/bin/env python3
"""Fetch tier-1 2025–2026 League of Legends draft data from Leaguepedia (Cargo API).

Source table : https://lol.fandom.com/wiki/Special:CargoTables/ScoreboardGames
Output       : data/raw/lol_raw.jsonl  (one JSON object per game)

The Cargo API rate-limits bursts, so requests are paced (3 s) and retried with backoff.
Re-running resumes from the games already in the cache file.
"""
import json, os, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(ROOT, 'data', 'raw')
CACHE = os.path.join(RAW_DIR, 'lol_raw.jsonl')
UA = 'SkyDraft-hackathon-research/1.0 (https://github.com/ljh1640/skydraft)'

FIELDS = ('OverviewPage,Tournament,Team1,Team2,WinTeam,Patch,DateTime_UTC,Gamelength,'
          'Team1Picks,Team2Picks,Team1Bans,Team2Bans,MatchId,GameId,Team1Score,Team2Score')

WHERE = (
    "DateTime_UTC >= '2025-01-01' AND ("
    "Tournament LIKE '%LCK%' OR Tournament LIKE '%LPL%' OR Tournament LIKE '%LEC%' OR "
    "Tournament LIKE '%LCS%' OR Tournament LIKE '%LTA%' OR Tournament LIKE '%LCP%' OR "
    "Tournament LIKE '%Worlds%' OR Tournament LIKE '%World Championship%' OR Tournament LIKE '%MSI%' OR "
    "Tournament LIKE '%Mid-Season%' OR Tournament LIKE '%First Stand%' OR "
    "Tournament LIKE '%Esports World Cup%' OR Tournament LIKE '%EWC%')"
)


def api(params, tries=8):
    url = 'https://lol.fandom.com/api.php?' + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            data = json.load(urllib.request.urlopen(req, timeout=60))
            if 'error' in data:
                if data['error'].get('code') == 'ratelimited':
                    time.sleep(10 * (i + 1))
                    continue
                raise RuntimeError(str(data['error'])[:300])
            return data
        except Exception as exc:  # network hiccup — back off and retry
            print('retry', i, exc, flush=True)
            time.sleep(8 * (i + 1))
    raise RuntimeError('too many retries')


def main():
    os.makedirs(RAW_DIR, exist_ok=True)
    seen = set()
    if os.path.exists(CACHE):
        for line in open(CACHE, encoding='utf-8'):
            try:
                seen.add(json.loads(line)['GameId'])
            except Exception:
                pass
    offset = 0
    while True:
        data = api({'action': 'cargoquery', 'format': 'json', 'tables': 'ScoreboardGames', 'fields': FIELDS,
                    'where': WHERE, 'order_by': 'DateTime_UTC ASC', 'limit': '500', 'offset': str(offset)})
        rows = data.get('cargoquery', [])
        print('offset', offset, 'rows', len(rows), 'total', len(seen), flush=True)
        if not rows:
            break
        with open(CACHE, 'a', encoding='utf-8') as f:
            for r in rows:
                t = r['title']
                gid = t.get('GameId', '')
                if gid in seen:
                    continue
                seen.add(gid)
                f.write(json.dumps(t, ensure_ascii=False) + '\n')
        if len(rows) < 500:
            break
        offset += 500
        time.sleep(3)
    print('DONE', len(seen), 'games →', CACHE)


if __name__ == '__main__':
    main()
