# SkyDraft Dataset Card

## Summary

| | |
|---|---|
| **Name** | SkyDraft draft dataset (tier-1 LoL, 2025–2026) |
| **Source** | Leaguepedia (`lol.fandom.com`) `ScoreboardGames` via the MediaWiki Cargo API |
| **Fetched** | 2026-12-19 (`scripts/fetch_leaguepedia.py`) |
| **Date range** | 2025-01-12 → 2026-11-14 |
| **Games** | 4,936 |
| **Series** | 1,959 (1,671 multi-game) |
| **Tournaments** | 73 |
| **Teams** | 78 |
| **Champions** | 164 |
| **Patches** | 35 (25.04 → 26.20) |
| **Blue-side win rate** | 53.87% |
| **Average game length** | 32.7 minutes |
| **Files** | `src/data/games.json` (820 KB), `champions.json`, `teams.json`, `tournaments.json`, `meta.json` |

League split: LPL 1,504 · LCK 1,057 · LEC 691 · LCP 504 · International 497 · LTA 423 · LCS 260 games.
Season split: 2025 → 2,556 games, 2026 → 2,380 games.

## Scope

**Included:** LCK (incl. LCK Cup, Road to MSI, Play-In/Playoffs), LPL (splits, playoffs, Grand Finals,
Regional Finals), LEC, LCS, LTA (North/South/Championship), LCP, Worlds (Play-In + Main Event), MSI,
First Stand, Esports World Cup.

**Excluded by name filter (`EXCLUDE_TOKENS`):** `LCK CL` (Challengers League), `LCK AS` (Academy Series),
`LPLOL` (Portuguese league — matched the LPL search), `Qualifier`, `Qualifying`, `Promotion`, `Wildcard`,
`OPQ`, `Fan Clash`.

Games without five picks for both teams are dropped (none in this pull). Champion placeholders (`None`)
are stripped from ban lists.

## Field dictionary (`games.json`)

| Key | Meaning |
|---|---|
| `s` | series index (row in `MatchId` order of first appearance) |
| `g` | game number inside the series (1–5, from the trailing number of `GameId`) |
| `d` | UTC date `YYYY-MM-DD` |
| `t` | tournament index → `tournaments.json[{ name, league }]`; league ∈ LCK, LPL, LEC, LCS, LTA, LCP, INT |
| `a`, `b` | team indices → `teams.json`; **`a` = Team 1 = blue side**, `b` = red side |
| `w` | winner: `1` = `a` (blue), `2` = `b` (red) |
| `p` | patch string (e.g. `26.20`) |
| `l` | game length in seconds |
| `x`, `y` | picks by `a` / `b`, 5 champion indices **in pick order** (the team's own pick order) |
| `n`, `m` | bans by `a` / `b`, champion indices in ban order (slots 0–2 are first-phase bans, 3–4 second-phase) |

Champion indices point into `champions.json`:

```json
{ "id": "Ahri", "name": "Ahri", "positions": ["MIDDLE"], "tags": ["Mage", "Assassin"] }
```

`id` is the Data Dragon key used for portraits:
`https://ddragon.leagueoflegends.com/cdn/16.24.1/img/champion/<id>.png`.

## Collection & processing

1. `scripts/fetch_leaguepedia.py` pages through the Cargo API (500 rows per request, 3 s pacing, retry with
   backoff on rate limits), keeps fields `OverviewPage, Tournament, Team1, Team2, WinTeam, Patch,
   DateTime_UTC, Gamelength, Team1Picks, Team2Picks, Team1Bans, Team2Bans, MatchId, GameId, Team1Score,
   Team2Score`, and caches raw rows in `data/raw/lol_raw.jsonl` (not committed; 5 MB).
2. `scripts/fetch_assets.py` downloads Data Dragon `champion.json` (16.24.1) and Meraki Analytics
   `champions.json` for positions.
3. `scripts/build_dataset.py` filters tournaments, normalises team-name case variants, maps champions to
   Data Dragon, parses series/game numbers, computes the verification stats, and writes the files above.
4. `scripts/train_model.py` trains the win-probability model from the built files.

## Verification built into the pipeline

- **Fearless rule:** scanning 49,360 picks across 1,959 series finds **0** champions picked twice inside the
  same series — globally across both teams. This is the evidence behind the Draft Room's default
  *Global Fearless* rule and the "Fearless Shift" scouting panel.
- **Draft integrity:** every game has 5 picks per team, no champion appears twice in the same game
  (pick or ban), and all indices are in range (`tests/data.test.mjs`).
- **No missing drafts:** all fetched tier-1 rows have complete pick lists.

## Known limitations

- Leaguepedia is community-maintained: date, patch or ban-order details can contain occasional manual
  entry errors; the pipeline only validates structural integrity, not ground-truth accuracy.
- `Team1Picks` order is treated as the team's pick order (standard for Leaguepedia scoreboards).
- Team names follow Leaguepedia spelling; case-only duplicates are folded to the most frequent spelling.
- Two 2026 champions (Locke, Zaahen) lack position data in the Meraki snapshot; positions were inferred
  from pro co-picks (see METHODOLOGY §3).
- Positions come from Meraki (pre-2026 snapshot) and reflect the champion's general role list, not the
  role it was played in each game.
- The raw dataset is a snapshot in time (fetched 2026-12-19); new games are not pulled automatically.

## Licensing & attribution

- Leaguepedia text/data is available under CC BY-SA 3.0; this project credits Leaguepedia as the source
  and does not imply endorsement.
- Champion names, images and Data Dragon metadata belong to Riot Games (Legal Jibber Jabber policy:
  https://www.riotgames.com/en/legal). SkyDraft is a non-commercial hackathon entry and is not endorsed
  by Riot Games.
- Meraki Analytics community data is used for champion positions.
- SkyDraft code: MIT (`LICENSE`).
