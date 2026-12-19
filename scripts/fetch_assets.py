#!/usr/bin/env python3
"""Fetch champion metadata used to build src/data/champions.json.

  * Riot Data Dragon champion.json  → official display names, ids (for portraits) and class tags
  * Meraki Analytics champions.json → community-maintained position data (TOP / JUNGLE / MIDDLE / BOTTOM / SUPPORT)

Output: data/raw/ddragon_champions.json, data/raw/meraki_champions.json
"""
import json, os, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(ROOT, 'data', 'raw')
UA = 'SkyDraft-hackathon-research/1.0 (https://github.com/ljh1640/skydraft)'

TARGETS = {
    'ddragon_champions.json': 'https://ddragon.leagueoflegends.com/cdn/16.24.1/data/en_US/champion.json',
    'meraki_champions.json': 'https://cdn.merakianalytics.com/riot/lol/resources/latest/en-US/champions.json',
}


def main():
    os.makedirs(RAW_DIR, exist_ok=True)
    for name, url in TARGETS.items():
        dest = os.path.join(RAW_DIR, name)
        req = urllib.request.Request(url, headers={'User-Agent': UA})
        data = urllib.request.urlopen(req, timeout=60).read()
        json.loads(data)  # sanity check
        open(dest, 'wb').write(data)
        print(name, len(data) // 1024, 'KB →', dest)


if __name__ == '__main__':
    main()
