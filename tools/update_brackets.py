"""
update_brackets.py — copies the NCAA's official tournament brackets for the app:
the College Football Playoff, the men's basketball tournament (March
Madness) and the women's volleyball tournament.

The NCAA publishes each bracket (with seeds, and which slot each winner
moves to) through the free "ncaa-api" project, but web pages aren't allowed
to read it directly. So a GitHub job runs this script every 30 minutes while
a tournament is on (see .github/workflows/brackets.yml). For each bracket it:

  1. downloads the NCAA's bracket,
  2. finds ESPN's id for every team and game (the app uses ESPN's ids, so
     tapping a game opens its ESPN page, and live scores come from ESPN),
  3. works out each game's region (East, West… or the volleyball regional
     sites), which the app uses to split the bracket into parts,
  4. writes brackets/<name>-<year>.json, e.g. brackets/cfp-2026.json.

Run by hand (writes into the folder you name):
    python3 tools/update_brackets.py OUTPUT_FOLDER                 # brackets in season now
    python3 tools/update_brackets.py OUTPUT_FOLDER --also mbb-2026 # plus an older one
"""

import argparse
import datetime as dt
import html
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from update_volleyball import EASTERN, TeamMatcher, get_json, lookup_key, ncaa, normalize  # noqa: E402

ESPN = "https://site.api.espn.com/apis/site/v2/sports"

# Each bracket: where it lives on both sites, which months it's played in,
# and how it's split up.
#   season(today) — the year the NCAA files it under
#   region_round  — the round whose games are the regional finals (None: no regions)
#   list_rounds   — rounds shown as a list above the bracket (the First Four)
BRACKETS = {
    "cfp": {
        "ncaa": "football/fbs", "espn": "football/college-football", "query": "groups=80",
        "months": [11, 12, 1, 2],
        "season": lambda today: today.year if today.month >= 7 else today.year - 1,
        "region_round": None, "list_rounds": [],
    },
    "mbb": {
        "ncaa": "basketball-men/d1", "espn": "basketball/mens-college-basketball", "query": "groups=100",
        "months": [3, 4],
        "season": lambda today: today.year,
        "region_round": 5, "list_rounds": [1],
    },
    "wvb": {
        "ncaa": "volleyball-women/d1", "espn": "volleyball/womens-college-volleyball", "query": "limit=400",
        "months": [11, 12, 1],
        "season": lambda today: today.year if today.month >= 7 else today.year - 1,
        "region_round": 4, "list_rounds": [],
    },
}

STATES = {"F": "post", "I": "in", "L": "in", "P": "pre"}


def clean(text):
    """'FINAL FOUR&#174;' -> 'Final Four', ' EAST' -> 'East'"""
    text = html.unescape(text or "").replace("®", "").strip()
    return text.title() if text.isupper() else text


def espn_names(team):
    """Every name ESPN uses for a team, made comparable"""
    names = [team.get(k, "") for k in ("location", "displayName", "shortDisplayName", "name", "abbreviation")]
    return {normalize(n) for n in names if n}


def ncaa_names(team):
    names = [team.get("nameShort", ""), team.get("nameFull", ""), (team.get("seoname") or "").replace("-", " ")]
    keys = set()
    for name in filter(None, names):
        keys.add(lookup_key(name))
        keys.add(lookup_key(re.sub(r"\(.*?\)", "", name)))
    return keys


class EspnDay:
    """ESPN's games on one day, for finding a bracket game's ESPN id"""
    cache = {}

    def __init__(self, espn, query, day):
        key = (espn, query, day)
        if key not in EspnDay.cache:
            data = get_json(f"{ESPN}/{espn}/scoreboard?dates={day}&{query}") or {}
            EspnDay.cache[key] = data.get("events", [])
        self.events = EspnDay.cache[key]

    def find(self, teams):
        """The ESPN game whose two teams match the NCAA's two teams"""
        for event in self.events:
            competitors = event["competitions"][0]["competitors"]
            ids = {}
            for team in teams:
                for c in competitors:
                    if ncaa_names(team) & espn_names(c["team"]):
                        ids[team["nameShort"]] = c["team"]["id"]
            if len(ids) == 2:
                note = (event["competitions"][0].get("notes") or [{}])[0].get("headline", "")
                return event["id"], ids, note
        return None, {}, ""


def build(name, cfg, year, matcher_cache):
    data = ncaa(f"/brackets/{cfg['ncaa']}/{year}")
    if not data or not data.get("championships"):
        print(f"{name}-{year}: no bracket yet")
        return None
    champ = data["championships"][0]
    games = champ["games"]
    by_position = {g["bracketPositionId"]: g for g in games}

    # ESPN ids for teams (from matched games first, then by name)
    team_ids = {}
    out_games = []
    regional_notes = {}
    for g in sorted(games, key=lambda g: g["bracketPositionId"]):
        teams = [t for t in g.get("teams", []) if t.get("nameShort")]
        top = next((t for t in teams if t.get("isTop")), None)
        bottom = next((t for t in teams if not t.get("isTop")), None)
        when = None
        if g.get("startTimeEpoch"):
            when = int(g["startTimeEpoch"]) * 1000
        elif g.get("startDate"):
            month, day, yr = g["startDate"].split("/")
            when = int(dt.datetime(int(yr), int(month), int(day), 12, tzinfo=EASTERN).timestamp() * 1000)

        espn_id = None
        if top and bottom and g.get("startDate"):
            month, day, yr = g["startDate"].split("/")
            espn_id, ids, note = EspnDay(cfg["espn"], cfg["query"], f"{yr}{month}{day}").find([top, bottom])
            team_ids.update(ids)
            if note:
                regional_notes[g["bracketPositionId"]] = note
        out_games.append({
            "id": g["bracketPositionId"],
            "round": g["bracketPositionId"] // 100,
            "next": g.get("victorBracketPositionId"),
            "nextSlot": 0 if g.get("victorGamePosition") == "Top" else 1,
            "section": g.get("sectionId"),
            "date": when,
            "timeKnown": bool(g.get("hasStartTime")),
            "state": STATES.get(g.get("gameState"), "pre"),
            "detail": g.get("finalMessage") or "",
            "espnId": espn_id,
            "teams": [top, bottom],
        })

    # Teams not matched through a game (e.g. waiting for an opponent): by name
    if cfg["espn"] not in matcher_cache:
        matcher_cache[cfg["espn"]] = TeamMatcher(f"{ESPN}/{cfg['espn']}")
    matcher = matcher_cache[cfg["espn"]]

    def team_out(team):
        if not team:
            return None
        espn_team = team_ids.get(team["nameShort"]) or matcher.find(
            {"short": team.get("nameShort", ""), "seo": team.get("seoname", ""), "full": team.get("nameFull", "")})
        return {"name": team["nameShort"], "seed": team.get("seed"), "score": team.get("score"),
                "winner": bool(team.get("isWinner")), "espnId": espn_team}

    for g in out_games:
        g["teams"] = [team_out(t) for t in g["teams"]]

    # Regions: each game belongs to the regional final it leads to
    region_round = cfg["region_round"]
    regions = []
    if region_round:
        finals = {g["id"]: g for g in out_games if g["round"] == region_round}

        def region_of(game):
            seen = 0
            while game and game["round"] < region_round and seen < 10:
                game = next((x for x in out_games if x["id"] == game["next"]), None)
                seen += 1
            return game["id"] if game and game["round"] == region_round else None

        for g in out_games:
            g["region"] = region_of(g) if g["round"] <= region_round else None
        ncaa_regions = {r.get("sectionId"): clean(r.get("title")) for r in champ.get("regions", [])}
        for number, (position, game) in enumerate(sorted(finals.items()), start=1):
            title = ncaa_regions.get(by_position[position].get("sectionId")) or ""
            note = regional_notes.get(position, "")
            site = re.search(r"- (.+?) Regional", note)
            regions.append({"id": position, "title": title or (site.group(1) if site else f"Region {number}")})
    else:
        for g in out_games:
            g["region"] = None

    for g in out_games:
        g.pop("section", None)

    return {
        "title": clean(champ.get("title")),
        "updated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "rounds": [{"number": r["roundNumber"], "title": clean(r["title"])} for r in champ.get("rounds", [])],
        "regionRound": region_round,
        "listRounds": cfg["list_rounds"],
        "regions": regions,
        "games": out_games,
        "unmatched": sorted(matcher.misses),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("out", help="folder to write brackets/ into")
    parser.add_argument("--also", action="append", default=[],
                        help="another bracket to build, e.g. mbb-2026 (can repeat)")
    args = parser.parse_args()

    today = dt.datetime.now(EASTERN).date()
    wanted = [(name, cfg["season"](today)) for name, cfg in BRACKETS.items() if today.month in cfg["months"]]
    for extra in args.also:
        name, year = extra.rsplit("-", 1)
        wanted.append((name, int(year)))

    folder = pathlib.Path(args.out) / "brackets"
    folder.mkdir(parents=True, exist_ok=True)
    matcher_cache = {}
    for name, year in wanted:
        try:
            bracket = build(name, BRACKETS[name], year, matcher_cache)
        except Exception as error:   # one bracket failing shouldn't stop the others
            print(f"{name}-{year}: skipped ({error})")
            continue
        if not bracket:
            continue
        path = folder / f"{name}-{year}.json"
        old = json.loads(path.read_text()) if path.exists() else None
        # Only rewrite the file if something besides the time changed
        if old and {**old, "updated": ""} == {**bracket, "updated": ""}:
            print(f"{name}-{year}: no changes")
            continue
        path.write_text(json.dumps(bracket, separators=(",", ":")))
        matched = sum(1 for g in bracket["games"] for t in g["teams"] if t and t["espnId"])
        teams = sum(1 for g in bracket["games"] for t in g["teams"] if t)
        print(f"{name}-{year}: {len(bracket['games'])} games, {matched}/{teams} team slots matched"
              + (f", unmatched: {bracket['unmatched']}" if bracket["unmatched"] else ""))


if __name__ == "__main__":
    main()
