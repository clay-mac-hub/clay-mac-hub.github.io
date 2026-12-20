// tournaments.js — every tournament the app follows, and how its games
// become a bracket.
//
// Each league lists its tournaments below. For each one:
//   when    — when in the year it's played (and shown on the league page):
//             [[years after the season year, month, day], [... end]].
//             The "season year" is ESPN's: e.g. NBA 2027 = the 2026–27 season,
//             college football 2026 = the fall 2026 season.
//   source  — where its games come from:
//     "playoffs" pro playoffs: ESPN's playoff games, seeds from the standings
//     "ncaa"     the NCAA's official bracket, copied by our GitHub job
//     "cup"      a soccer cup: rounds from ESPN's round names, two-leg ties added up
//     "labeled"  games whose ESPN label names the tournament (conference
//                tournaments, bowl games, early-season events)
//     "nbaCup"   the NBA Cup: group tables, then a knockout bracket
//     "national" USA Soccer: whatever competitions the national teams are in
//
// Every tournament comes out in the same shape (see emptyTournament below),
// which the tournament screen draws.

import { BASE, getJSON, cachedJSON, toGames, fetchScoreboard, fetchTeams } from "./espn.js";

const COLLEGE_LOGO = id => `https://a.espncdn.com/i/teamlogos/ncaa/500/${id}.png`;

// Where our GitHub job saves the NCAA brackets (the same branch as the volleyball stats)
const BRACKET_DATA = "https://raw.githubusercontent.com/clay-mac-hub/clay-mac-hub.github.io/volleyball-data/brackets";

export const TOURNAMENTS = {
  nfl: [{
    id: "playoffs", name: "NFL Playoffs", source: "playoffs",
    when: [[1, 1, 1], [1, 2, 25]],
    postseasonWeeks: [1, 2, 3, 4, 5],
    rounds: [
      { name: "Wild Card", label: /Wild Card/, bestOf: 1 },
      { name: "Divisional", label: /Divisional/, bestOf: 1 },
      { name: "Conference Championship", label: /Championship/, bestOf: 1 },
    ],
    final: { name: "Super Bowl", label: /Super Bowl/, bestOf: 1 },
    firstRound: [[1], [4, 5], [3, 6], [2, 7]],
    conferences: ["AFC", "NFC"],
  }],
  nba: [
    { id: "cup", name: "NBA Cup", source: "nbaCup",
      when: [[-1, 10, 28], [-1, 12, 31]], months: [[-1, 10], [-1, 11], [-1, 12]] },
    { id: "playoffs", name: "NBA Playoffs", source: "playoffs",
      when: [[0, 4, 8], [0, 7, 5]], months: [[0, 4], [0, 5], [0, 6]],
      rounds: [
        { name: "First Round", label: /1st Round/, bestOf: 7 },
        { name: "Conference Semifinals", label: /Semifinals/, bestOf: 7 },
        { name: "Conference Finals", label: /(East|West) Finals/, bestOf: 7 },
      ],
      final: { name: "NBA Finals", label: /NBA Finals/, bestOf: 7 },
      playIn: /Play-In/,
      firstRound: [[1, 8], [4, 5], [3, 6], [2, 7]],
      conferences: ["East", "West"] },
  ],
  nhl: [{
    id: "playoffs", name: "Stanley Cup Playoffs", source: "playoffs",
    when: [[0, 4, 12], [0, 7, 5]], months: [[0, 4], [0, 5], [0, 6]],
    rounds: [
      { name: "First Round", label: /1st Round/, bestOf: 7 },
      { name: "Second Round", label: /2nd Round/, bestOf: 7 },
      { name: "Conference Final", label: /(East|West) Final/, bestOf: 7 },
    ],
    final: { name: "Stanley Cup Final", label: /Stanley Cup Final/, bestOf: 7 },
    firstRound: [[1, 8], [4, 5], [3, 6], [2, 7]],
    conferences: ["East", "West"],
  }],
  mlb: [{
    id: "postseason", name: "MLB Postseason", source: "playoffs",
    when: [[0, 9, 25], [0, 11, 15]], months: [[0, 9], [0, 10], [0, 11]],
    rounds: [
      { name: "Wild Card Series", label: /WC\b|Wild Card/, bestOf: 3 },
      { name: "Division Series", label: /DS\b/, bestOf: 5 },
      { name: "Championship Series", label: /CS\b/, bestOf: 7 },
    ],
    final: { name: "World Series", label: /World Series/, bestOf: 7 },
    firstRound: [[1], [4, 5], [3, 6], [2]],
    conferences: ["AL", "NL"],
  }],
  cfb: [
    { id: "cfp", name: "College Football Playoff", source: "ncaa", file: "cfp",
      when: [[0, 12, 1], [1, 2, 5]] },
    { id: "bowls", name: "Bowl Games", source: "labeled", list: true,
      when: [[0, 12, 10], [1, 1, 25]], months: [[0, 12], [1, 1]],
      include: g => g.slug === "post-season" && !/College Football Playoff/.test(g.label) },
    { id: "conference", name: "Conference Championships", source: "labeled", list: true,
      when: [[0, 11, 27], [0, 12, 20]], months: [[0, 11], [0, 12]],
      include: g => g.slug !== "post-season" && /Championship/.test(g.label) },
  ],
  cbb: [
    { id: "in-season", name: "Early-Season Tournaments", source: "labeled", multi: true, daily: true,
      when: [[-1, 11, 3], [-1, 12, 31]],
      include: g => g.type === "TRNMNT" },
    { id: "conference", name: "Conference Tournaments", source: "labeled", multi: true,
      when: [[0, 3, 1], [0, 3, 22]], months: [[0, 3]],
      include: g => / - /.test(g.label) && /(Championship|Tournament|Playoffs)/.test(g.label) && !/NCAA|NIT/.test(g.label) },
    { id: "ncaa", name: "NCAA Tournament", source: "ncaa", file: "mbb",
      when: [[0, 3, 15], [0, 4, 25]] },
  ],
  wvb: [
    { id: "in-season", name: "Early-Season Tournaments", source: "labeled", multi: true, daily: true,
      when: [[0, 8, 20], [0, 10, 31]],
      include: g => g.type === "QRR" && g.label && !/NCAA/.test(g.label) },
    { id: "conference", name: "Conference Tournaments", source: "labeled", multi: true,
      when: [[0, 11, 15], [0, 12, 5]], months: [[0, 11], [0, 12]],
      include: g => / - /.test(g.label) && /(Championship|Tournament)/.test(g.label) && !/NCAA/.test(g.label) },
    { id: "ncaa", name: "NCAA Tournament", source: "ncaa", file: "wvb",
      when: [[0, 11, 28], [1, 1, 5]] },
  ],
  epl: [
    { id: "fa-cup", name: "FA Cup", source: "cup", espn: "eng.fa",
      when: [[0, 10, 25], [1, 5, 31]] },
    { id: "league-cup", name: "League Cup", source: "cup", espn: "eng.league_cup",
      when: [[0, 8, 1], [1, 3, 31]] },
  ],
  ucl: [
    { id: "knockouts", name: "Champions League Knockouts", source: "cup", espn: "uefa.champions",
      when: [[1, 1, 25], [1, 6, 15]], months: [[1, 2], [1, 3], [1, 4], [1, 5], [1, 6]],
      leaguePhase: true },
  ],
  usa: [
    { id: "national", source: "national" },
  ],
};

// ---------- Which tournaments are on now ----------

// The window a tournament is shown in, for one season year
function windowFor(def, year) {
  const [[ya, ma, da], [yb, mb, db]] = def.when;
  return [new Date(year + ya, ma - 1, da), new Date(year + yb, mb - 1, db, 23, 59)];
}

// The tournaments to show on a league page right now:
// [{ def, year, key }], where key goes in the address (e.g. "playoffs-2026")
export async function currentTournaments(league, now = new Date()) {
  const found = [];
  for (const def of TOURNAMENTS[league.id] ?? []) {
    if (def.source === "national") {
      found.push(...await nationalCompetitions(league, now));
      continue;
    }
    for (let year = now.getFullYear() - 2; year <= now.getFullYear() + 1; year++) {
      const [from, to] = windowFor(def, year);
      if (now >= from && now <= to) found.push({ def, year, key: `${def.id}-${year}` });
    }
  }
  return found;
}

// "playoffs-2026" -> that tournament's definition and season year
// (USA Soccer keys look like "concacaf.nations.league-2026")
export async function findTournament(league, key) {
  if (league.nationalTeams) {
    const all = await nationalCompetitions(league, new Date());
    return all.find(t => t.key === key) ?? null;
  }
  const match = /^(.+)-(\d{4})$/.exec(key ?? "");
  if (!match) return null;
  const [, id, year] = match;
  const def = (TOURNAMENTS[league.id] ?? []).find(d => d.id === id);
  return def ? { def, year: Number(year), key } : null;
}

// ---------- The shape every tournament comes out in ----------

// A tournament:
// { name, state ("pre", "in" or "post"), status ("Semifinals · 4 teams left"),
//   champion (team or null), start (date of the first game),
//   sections: [{ name, rounds: [{ name, matchups }] }]   — the bracket, in parts
//             (conferences or regions, then the final rounds). Matchups are
//             in display order, top to bottom.
//   finals:   the same, for the rounds after the parts meet (or null)
//   lists:    [{ name, games }]  — games shown as a plain list (e.g. play-in, bowls)
//   groups:   [{ name, columns, rows: [{ team, values }] }]  — group tables
//   events:   [{ key, name, status, state }]  — for collections, like
//             conference tournaments: each opens its own bracket
//   leagueLink: true when the league's standings page has more (Champions League)
// }
//
// A matchup (one box on the bracket):
// { teams: [slot, slot],   slot = { team, seed, score } or null (not decided yet)
//   winner: 0 or 1 or null, state, summary ("Leads 3-2", "Agg 4-2", "Sat 1/16"),
//   gameId (the game to open when tapped), bye (true for a team with a bye) }
function emptyTournament(name) {
  return { name, state: "pre", status: "", champion: null, start: null,
           sections: [], finals: null, lists: [], groups: [], events: [] };
}

// ---------- Loading one tournament ----------

// Load a tournament (from currentTournaments or findTournament).
// For a collection (e.g. conference tournaments), pass eventName to get
// one tournament in it.
export async function fetchTournament(league, { def, year }, eventName = null) {
  let tournament;
  if (def.source === "playoffs") tournament = await playoffsTournament(league, def, year);
  else if (def.source === "ncaa") tournament = await ncaaTournament(league, def, year);
  else if (def.source === "cup") tournament = await cupTournament(def, year);
  else if (def.source === "labeled") tournament = await labeledTournament(league, def, year, eventName);
  else if (def.source === "nbaCup") tournament = await nbaCupTournament(league, def, year);
  if (!tournament) return null;
  describe(tournament);
  return tournament;
}

// ---------- Reading ESPN's games ----------

// One ESPN game, with the extra details tournaments need
function readEvent(event) {
  const [game] = toGames([event]);
  if (!game) return null;
  const comp = event.competitions[0];
  const competitor = side => comp.competitors.find(c => c.homeAway === side) ?? {};
  const isTbd = team => !team.id || team.id.startsWith("-") || /^TBD$/i.test(team.abbr ?? "");
  return {
    ...game,
    label: comp.notes?.[0]?.headline ?? "",
    slug: event.season?.slug ?? "",
    roundTitle: comp.series?.title && comp.series.title !== "Playoff Series" ? comp.series.title : "",
    type: comp.type?.abbreviation ?? "",
    seriesSummary: comp.series?.summary ?? "",
    // soccer: which team goes through (after a 2nd leg or penalties)
    advances: competitor("home").advance ? "home" : competitor("away").advance ? "away" : null,
    tbd: isTbd(game.home) || isTbd(game.away),
  };
}

// Every game in some months ([[years after the season year, month], ...]).
// Asks for one month at a time (ESPN answers "dates=202605" with the whole
// month). ESPN stops at 1,000 games, so a busier month (college volleyball
// in November) is asked for day by day instead, only between from and to.
const MOST_GAMES = 1000;
async function gamesInMonths(path, months, year, query = "", until = null, from = null, to = null) {
  const two = n => String(n).padStart(2, "0");
  query = query.replace(/(^|&)limit=\d+/, "");   // we set the limit ourselves
  const wanted = months
    .map(([y, m]) => ({ y: year + y, m }))
    .filter(({ y, m }) => !until || new Date(y, m - 1, 1) <= until);
  const answers = await Promise.all(wanted.map(async ({ y, m }) => {
    const data = await cachedJSON(`${BASE}/${path}/scoreboard?dates=${y}${two(m)}&limit=${MOST_GAMES}${query ? `&${query}` : ""}`)
      .catch(() => ({ events: [] }));
    if ((data.events?.length ?? 0) < MOST_GAMES) return data.events ?? [];
    // Too many for one answer: one day at a time
    const first = new Date(Math.max(new Date(y, m - 1, 1), from ?? 0));
    const last = new Date(Math.min(new Date(y, m, 0, 23, 59), to ?? Infinity, until ?? Infinity));
    return (await eventsOnDays(path, first, last, query)).flat();
  }));
  return uniqueGames(answers.flat());
}

// Every game on each day between two dates (for busy leagues where a whole
// month is too many games for one answer)
async function gamesOnDays(path, from, to, query = "") {
  return uniqueGames((await eventsOnDays(path, from, to, query)).flat());
}

function eventsOnDays(path, from, to, query = "") {
  const two = n => String(n).padStart(2, "0");
  query = query.replace(/(^|&)limit=\d+/, "");
  const days = [];
  for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
    days.push(`${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`);
  }
  return Promise.all(days.map(day =>
    cachedJSON(`${BASE}/${path}/scoreboard?dates=${day}&limit=${MOST_GAMES}${query ? `&${query}` : ""}`)
      .then(a => a.events ?? [], () => [])));
}

function uniqueGames(events) {
  const games = new Map();
  for (const event of events) {
    const game = readEvent(event);
    if (game) games.set(game.id, game);
  }
  return [...games.values()].sort((a, b) => a.date - b.date);
}

// The months a tournament's window covers, as [[years after, month], ...]
function monthsOf(def) {
  const [[ya, ma], [yb, mb]] = def.when;
  const months = [];
  for (let y = ya, m = ma; y < yb || (y === yb && m <= mb); m++) {
    if (m > 12) { m = 1; y++; }
    months.push([y, m]);
  }
  return months;
}

// Only ask for months up to about six weeks from now: later ones are empty
function lookAhead() {
  return new Date(Date.now() + 45 * 86400_000);
}

// ---------- Matchups ----------

const teamIds = matchup => matchup.teams.map(slot => slot?.team?.id);
const winnerOf = matchup => matchup.winner == null ? null : matchup.teams[matchup.winner];

// A single game as a matchup (better seed, or the away team, on top)
function gameMatchup(game) {
  const slot = side => ({ team: game[side], seed: null, score: game.state === "pre" ? null : game[side].score });
  const teams = [slot("away"), slot("home")];
  let winner = null;
  if (game.state === "post") {
    if (game.advances) winner = game.advances === "away" ? 0 : 1;
    else if (game.away.winner) winner = 0;
    else if (game.home.winner) winner = 1;
  }
  return { teams, winner, state: game.state, summary: gameSummary(game), gameId: game.id,
           date: game.date, games: [game] };
}

// "Final", "Q3 5:12" or "Sat 1/16 8:00 PM"
function gameSummary(game) {
  if (game.state !== "pre") return game.detail;
  const day = game.date.toLocaleDateString(undefined, { weekday: "short", month: "numeric", day: "numeric" });
  if (!game.timeKnown) return day;
  return `${day} ${game.date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

// Several games between the same two teams: a best-of series
function seriesMatchup(games, bestOf, seeds) {
  const [first] = games;
  const ids = [first.away.id, first.home.id];
  // better seed on top
  if ((seeds[ids[1]]?.seed ?? 99) < (seeds[ids[0]]?.seed ?? 99)) ids.reverse();
  const teamOf = id => games.map(g => (g.home.id === id ? g.home : g.away.id === id ? g.away : null)).find(Boolean);
  const wins = ids.map(id => games.filter(g => g.state === "post" &&
    ((g.home.id === id && g.home.winner) || (g.away.id === id && g.away.winner))).length);

  const needed = Math.ceil(bestOf / 2);
  const winner = wins[0] >= needed ? 0 : wins[1] >= needed ? 1 : null;
  const live = games.find(g => g.state === "in");
  const next = games.find(g => g.state === "pre");
  const latest = live ?? [...games].reverse().find(g => g.state === "post") ?? next;

  let summary;
  if (bestOf === 1) summary = gameSummary(latest);
  else if (winner != null) summary = `${teamOf(ids[winner]).abbr} wins ${wins[winner]}-${wins[1 - winner]}`;
  else if (live) summary = `Live · Game ${games.indexOf(live) + 1}`;
  else if (wins[0] === wins[1]) summary = wins[0] ? `Tied ${wins[0]}-${wins[1]}` : gameSummary(next ?? latest);
  else summary = `${teamOf(ids[wins[0] > wins[1] ? 0 : 1]).abbr} leads ${Math.max(...wins)}-${Math.min(...wins)}`;

  return {
    teams: ids.map((id, i) => ({
      team: teamOf(id), seed: seeds[id]?.seed ?? null,
      score: bestOf === 1 ? (latest.state === "pre" ? null : teamOf(id).score)
           : games.some(g => g.state !== "pre") ? String(wins[i]) : null,
    })),
    winner, state: winner != null ? "post" : live ? "in" : games.some(g => g.state === "post") ? "in" : "pre",
    summary, gameId: (live ?? next ?? latest).id, date: first.date, games,
  };
}

// Two-legged soccer ties (or one match): goals added up
function tieMatchup(games) {
  if (games.length === 1) return gameMatchup(games[0]);
  const [first] = games;
  const ids = [first.home.id, first.away.id];   // the first leg's home team on top
  const teamOf = id => (first.home.id === id ? first.home : first.away);
  const goals = ids.map(id => games.reduce((sum, g) => {
    if (g.state === "pre") return sum;
    const side = g.home.id === id ? g.home : g.away;
    return sum + (Number(side.score) || 0);
  }, 0));
  const last = games.at(-1);
  let winner = null;
  if (last.state === "post") {
    const through = last.advances ? last[last.advances].id
      : last.home.winner ? last.home.id : last.away.winner ? last.away.id
      : goals[0] > goals[1] ? ids[0] : goals[1] > goals[0] ? ids[1] : null;
    winner = through == null ? null : ids.indexOf(through);
  }
  const started = games.some(g => g.state !== "pre");
  const live = games.find(g => g.state === "in");
  return {
    teams: ids.map((id, i) => ({ team: teamOf(id), seed: null, score: started ? String(goals[i]) : null })),
    winner,
    state: winner != null ? "post" : live ? "in" : started ? "in" : "pre",
    summary: live ? `Live · ${live.detail}`
      : winner != null || started ? `Agg ${goals[0]}-${goals[1]}` + (last.state === "pre" ? ` · 2nd leg ${gameSummary(last)}` : "")
      : gameSummary(first),
    gameId: (live ?? games.find(g => g.state === "pre") ?? last).id,
    date: first.date, games,
  };
}

// A box for a matchup that isn't set yet: the teams known so far (winners
// of the matchups that lead into it)
function placeholder(feeders = []) {
  const teams = [0, 1].map(i => feeders[i] ? copySlot(winnerOf(feeders[i])) : null);
  return { teams, winner: null, state: "pre", summary: "", gameId: null, date: null, games: [],
           placeholder: true, feeders };
}
const copySlot = slot => slot ? { team: slot.team, seed: slot.seed, score: null } : null;

// Put each round's matchups in bracket order, and add boxes for matchups
// that aren't set yet. rounds: [{ name, matchups, size }] where size is how
// many matchups the round will have (if known).
// drawn: true for cups that draw each round's pairings (FA Cup), so a box
// that isn't set yet can't say who's in it.
//
// Works forward: the first round in date order (or as given), then each
// later matchup goes next to the matchups its teams came from.
function arrangeRounds(rounds, { drawn = false } = {}) {
  for (let r = 0; r < rounds.length; r++) {
    const round = rounds[r];
    if (r === 0) {
      round.matchups.sort((a, b) => (a.order ?? a.date ?? 0) - (b.order ?? b.date ?? 0));
      while (round.size && round.matchups.length < round.size) round.matchups.push(placeholder());
      continue;
    }
    const previous = rounds[r - 1].matchups;
    const linked = new Set();
    for (const matchup of round.matchups) {
      const from = previous
        .map((m, i) => ({ m, i }))
        .filter(({ m }) => winnerOf(m) && teamIds(matchup).includes(winnerOf(m).team.id));
      from.forEach(({ i }) => linked.add(i));
      matchup.key = from.length ? Math.min(...from.map(f => f.i)) : Infinity;
    }
    // How many matchups this round will have: given, or half the last round
    const size = round.size ?? Math.max(1, Math.ceil(previous.length / 2));
    const halving = size < previous.length;
    const loose = previous.map((m, i) => i).filter(i => !linked.has(i));
    while (round.matchups.length < size && loose.length) {
      const group = halving ? loose.splice(0, 2) : loose.splice(0, 1);
      const box = drawn ? placeholder() : placeholder(group.map(i => previous[i]));
      box.key = group[0];
      round.matchups.push(box);
    }
    round.matchups.sort((a, b) => (a.key - b.key) || ((a.date ?? 0) - (b.date ?? 0)));
  }

  // Then work back from the final, so each pair of matchups sits right
  // beside the one its winners meet in (top team's matchup first)
  for (let r = rounds.length - 2; r >= 0; r--) {
    const current = rounds[r].matchups;
    const used = new Set();
    const ordered = [];
    for (const next of rounds[r + 1].matchups) {
      const feeds = next.feeders ?? current
        .filter(m => winnerOf(m) && teamIds(next).includes(winnerOf(m).team.id))
        .sort((a, b) => teamIds(next).indexOf(winnerOf(a).team.id) - teamIds(next).indexOf(winnerOf(b).team.id));
      for (const m of feeds) {
        if (!used.has(m) && current.includes(m)) { used.add(m); ordered.push(m); }
      }
    }
    rounds[r].matchups = [...ordered, ...current.filter(m => !used.has(m))];
  }
  return rounds;
}

// A big bracket with no regions (e.g. 16 teams) splits into a top half and a
// bottom half, so each part fits on the screen; the last round is the final
function splitInHalves(rounds, finalName) {
  if (rounds.length < 3 || rounds[0].matchups.length <= 8) {
    return { sections: [{ name: "", rounds }], finals: null };
  }
  const half = (round, top) => {
    const mid = Math.ceil(round.matchups.length / 2);
    return { name: round.name, matchups: top ? round.matchups.slice(0, mid) : round.matchups.slice(mid) };
  };
  const early = rounds.slice(0, -1);
  return {
    sections: [
      { name: "Top Half", rounds: early.map(r => half(r, true)) },
      { name: "Bottom Half", rounds: early.map(r => half(r, false)) },
    ],
    finals: { name: finalName ?? rounds.at(-1).name, rounds: rounds.slice(-1) },
  };
}

// ---------- Status line, champion, teams left ----------

function describe(t) {
  const rounds = [...t.sections.flatMap(s => s.rounds), ...(t.finals?.rounds ?? [])];
  const matchups = rounds.flatMap(r => r.matchups);
  const games = [...matchups.flatMap(m => m.games),
                 ...t.lists.flatMap(l => l.games ?? l.matchups.flatMap(m => m.games))];
  const eventStates = t.events.map(e => e.state);

  if (games.length) t.start = new Date(Math.min(...games.map(g => g.date)));
  const anyStarted = games.some(g => g.state !== "pre") || eventStates.some(s => s !== "pre");
  const allDone = (games.length || t.events.length) &&
    games.every(g => g.state === "post") && eventStates.every(s => s === "post");

  // The bracket's last matchup decides the champion
  const final = (t.finals?.rounds ?? t.sections[0]?.rounds ?? []).at(-1)?.matchups;
  const championSlot = final?.length === 1 ? winnerOf(final[0]) : null;
  t.champion = championSlot?.team ?? null;

  if (t.champion) {
    t.state = "post";
    t.status = `Champion: ${t.champion.name}`;
  } else if (allDone && !rounds.length) {
    t.state = "post";
    t.status = t.events.length ? `${t.events.length} tournaments · all finished` : "All games finished";
  } else if (allDone && games.length && Date.now() - Math.max(...games.map(g => g.date)) > 2 * 86400_000) {
    // Every game ESPN lists is over (sometimes it never lists the final)
    t.state = "post";
    t.status = "Finished";
  } else if (anyStarted) {
    t.state = "in";
    // The earliest round still being played
    const current = rounds.find(r => r.matchups.some(m => m.winner == null && !m.bye && m.teams.some(Boolean)));
    const out = new Set(matchups.filter(m => m.winner != null)
      .map(m => m.teams[1 - m.winner]?.team?.id).filter(Boolean));
    const all = new Set(matchups.flatMap(m => m.teams.map(s => s?.team?.id)).filter(Boolean));
    const left = [...all].filter(id => !out.has(id)).length;
    // (before the bracket starts, an early round shown as a list)
    const earlyRound = t.lists.find(l => !l.hidden && l.games?.some(g => g.state !== "post"));
    if (current && !current.matchups.every(m => m.placeholder)) {
      t.status = `${current.name}${left > 1 ? ` · ${left} teams left` : ""}`;
    } else if (earlyRound && rounds.length) t.status = earlyRound.name;
    else if (current) t.status = current.name;
    else if (rounds.some(r => r.matchups.some(m => m.placeholder))) {
      t.status = `Next: ${rounds.find(r => r.matchups.some(m => m.placeholder)).name}`;
    }
    else if (t.events.length) t.status = `${t.events.filter(e => e.state === "in").length} in progress`;
    else {
      const done = games.filter(g => g.state === "post").length;
      t.status = `${done} of ${games.length} games played`;
    }
  } else if (t.start) {
    t.state = "pre";
    t.status = `Starts ${t.start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}`;
  } else {
    t.status = "Schedule not set yet";
  }
}

// ---------- Pro playoffs (NFL, NBA, NHL, MLB) ----------

// Seeds and conferences from the standings: { teamId: { seed, conference, team } }
async function playoffSeeds(league, year) {
  const data = await getJSON(`https://site.api.espn.com/apis/v2/sports/${league.path}/standings?level=2&season=${year}`)
    .catch(() => null);
  const seeds = {};
  (data?.children ?? []).forEach((conference, index) => {
    for (const entry of conference.standings?.entries ?? []) {
      const stat = entry.stats.find(s => s.type === "playoffseed" || s.name === "playoffSeed");
      const team = entry.team;
      seeds[team.id] = {
        seed: Number(stat?.value) || null,
        conference: index,
        team: { id: team.id, name: team.displayName, shortName: team.shortDisplayName ?? team.displayName,
                abbr: team.abbreviation, logo: team.logos?.[0]?.href ?? "" },
      };
    }
  });
  return seeds;
}

async function playoffsTournament(league, def, year) {
  const gamesFetch = def.postseasonWeeks
    ? Promise.all(def.postseasonWeeks.map(week =>
        cachedJSON(`${BASE}/${league.path}/scoreboard?seasontype=3&week=${week}&dates=${year}`)
          .catch(() => ({ events: [] }))))
        .then(answers => uniqueGames(answers.flatMap(a => a.events ?? [])))
    : gamesInMonths(league.path, def.months, year, "", lookAhead());
  const [games, seeds] = await Promise.all([gamesFetch, playoffSeeds(league, year)]);

  const t = emptyTournament(def.name);
  if (def.playIn) {
    const playIn = games.filter(g => def.playIn.test(g.label));
    if (playIn.length) t.lists.push({ name: "Play-In Tournament", games: playIn });
  }

  // Which round a game belongs to (-1 = the final), or null if it isn't a playoff game
  const roundOf = game => {
    if (def.final.label.test(game.label)) return -1;
    const i = def.rounds.findIndex(r => r.label.test(game.label));
    return i === -1 ? null : i;
  };
  const playoffGames = games.filter(g => roundOf(g) != null && !(def.playIn?.test(g.label)));
  const real = playoffGames.filter(g => !g.tbd);

  // Group the games into series: same round, same two teams
  const series = new Map();
  for (const game of real) {
    const key = `${roundOf(game)}:${[game.home.id, game.away.id].sort().join("-")}`;
    if (!series.has(key)) series.set(key, []);
    series.get(key).push(game);
  }
  const matchups = [...series.entries()].map(([key, list]) => {
    const round = Number(key.split(":")[0]);
    const bestOf = round === -1 ? def.final.bestOf : def.rounds[round].bestOf;
    const m = seriesMatchup(list, bestOf, seeds);
    m.round = round;
    m.conference = round === -1 ? null : seeds[list[0].home.id]?.conference ?? seeds[list[0].away.id]?.conference ?? 0;
    return m;
  });

  // Build each conference's bracket from the standard seed layout
  const started = matchups.length > 0;
  t.sections = def.conferences.map((name, conference) => {
    const mine = matchups.filter(m => m.conference === conference);
    const rounds = def.rounds.map((r, i) => ({ name: r.name, matchups: [] }));

    // First round: each box holds the seeds it's set up for (or a bye)
    rounds[0].matchups = def.firstRound.map(pair => {
      const actual = mine.find(m => m.round === 0 && m.teams.every(s => pair.includes(s.seed)))
        ?? mine.find(m => m.round === 0 && m.teams.some(s => pair.includes(s.seed)) && !m.used);
      if (actual) { actual.used = true; return actual; }
      if (pair.length === 1 && started) {
        const team = Object.values(seeds).find(s => s.conference === conference && s.seed === pair[0]);
        if (team) {
          return { teams: [{ team: team.team, seed: pair[0], score: null }, null], winner: 0, bye: true,
                   state: "post", summary: "Bye", gameId: null, date: null, games: [] };
        }
      }
      return placeholder();
    });
    // Any first-round series that didn't fit the seed layout fills an empty box
    for (const m of mine.filter(m => m.round === 0 && !m.used)) {
      const i = rounds[0].matchups.findIndex(x => x.placeholder);
      if (i !== -1) { rounds[0].matchups[i] = m; m.used = true; }
    }

    // Later rounds: each box is fed by two boxes of the round before
    for (let r = 1; r < rounds.length; r++) {
      const feeders = rounds[r - 1].matchups;
      const size = Math.ceil(feeders.length / 2);
      const actual = mine.filter(m => m.round === r);
      rounds[r].matchups = Array.from({ length: size }, (_, i) => {
        const from = feeders.slice(i * 2, i * 2 + 2);
        const fromIds = from.flatMap(f => f.teams.map(s => s?.team?.id)).filter(Boolean);
        // The series whose teams came from these two boxes (best fit, for leagues that reseed)
        const best = actual
          .filter(m => !m.used)
          .map(m => ({ m, fit: teamIds(m).filter(id => fromIds.includes(id)).length }))
          .sort((a, b) => b.fit - a.fit)[0];
        if (best && best.fit > 0) { best.m.used = true; return best.m; }
        return placeholder(from);
      });
      // NFL reseeds: a series may not fit either box; put it in an empty one
      for (const m of actual.filter(m => !m.used)) {
        const i = rounds[r].matchups.findIndex(x => x.placeholder);
        if (i !== -1) { rounds[r].matchups[i] = m; m.used = true; }
      }
    }
    return { name, rounds };
  });

  const final = matchups.find(m => m.round === -1)
    ?? placeholder(t.sections.map(s => s.rounds.at(-1).matchups[0]));
  t.finals = { name: def.final.name, rounds: [{ name: def.final.name, matchups: [final] }] };

  // Not started: use the first scheduled game's date for "Starts …"
  if (!real.length && playoffGames.length) {
    t.lists.push({ name: "Schedule", games: playoffGames.slice(0, 1), hidden: true });
  }
  return t;
}

// ---------- NCAA brackets (College Football Playoff, March Madness, volleyball) ----------

// Our GitHub job saves each bracket as brackets/<file>-<year>.json, with
// ESPN's ids for every team and game. Live scores come from ESPN on top.
async function ncaaTournament(league, def, year) {
  // (no-cache: always ask whether the file changed, so a new bracket shows right away)
  const response = await fetch(`${BRACKET_DATA}/${def.file}-${year}.json`, { cache: "no-cache" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Bracket returned ${response.status}`);
  const data = await response.json();

  // Today's ESPN scores, for games being played right now
  const today = await fetchScoreboard(league).catch(() => []);
  const live = new Map(today.map(g => [g.id, g]));

  const t = emptyTournament(def.name);
  const byId = new Map();
  for (const g of data.games) {
    const fresh = g.espnId && live.get(g.espnId);
    const slot = (team, side) => {
      if (!team) return null;
      const espnTeam = fresh && [fresh.home, fresh.away].find(x => x.id === team.espnId);
      return {
        team: { id: team.espnId ?? `ncaa-${team.name}`, name: team.name, shortName: team.name,
                abbr: team.name, logo: team.espnId ? COLLEGE_LOGO(team.espnId) : "" },
        seed: team.seed ?? null,
        score: espnTeam && fresh.state !== "pre" ? espnTeam.score : team.score ?? null,
      };
    };
    const teams = g.teams.map(slot);
    const state = fresh?.state ?? g.state;
    let winner = g.teams.findIndex(team => team?.winner);
    if (fresh?.state === "post") {
      winner = g.teams.findIndex(team => team && [fresh.home, fresh.away].find(x => x.id === team.espnId)?.winner);
    }
    const date = g.date ? new Date(g.date) : null;
    const matchup = {
      id: g.id, next: g.next, nextSlot: g.nextSlot, round: g.round, region: g.region,
      teams, winner: winner === -1 ? null : winner, state,
      summary: state === "in" ? (fresh?.detail ?? "Live")
        : state === "post" ? (fresh?.detail ?? "Final")
        : date ? gameSummary({ state: "pre", date, timeKnown: g.timeKnown !== false }) : "",
      gameId: g.espnId ?? null, date, games: [],
    };
    // count games so the status line knows what's been played
    if (teams.some(Boolean)) matchup.games = [{ state, date: date ?? new Date() }];
    byId.set(g.id, matchup);
  }

  // Byes (the College Football Playoff's top 4 seeds): the NCAA lists them as
  // empty first-round games, while the team already waits in the next game
  const firstRound = Math.min(...data.games.map(g => g.round));
  for (const m of byId.values()) {
    const waiting = byId.get(m.next)?.teams[m.nextSlot];
    if (m.round === firstRound && !m.teams.some(Boolean) && waiting) {
      Object.assign(m, { teams: [{ ...waiting, score: null }, null], winner: 0, bye: true,
                         state: "post", summary: "", games: [] });
    }
  }

  // Put a part of the bracket in order by following it back from its last game
  const roundName = number => data.rounds.find(r => r.number === number)?.title ?? `Round ${number}`;
  const children = id => [...byId.values()].filter(m => m.next === id).sort((a, b) => a.nextSlot - b.nextSlot);
  const collect = (top, rounds) => {
    const columns = new Map(rounds.map(r => [r, []]));
    const walk = m => {
      for (const child of children(m.id)) walk(child);
      columns.get(m.round)?.push(m);
    };
    walk(top);
    // Depth-first puts each game after the games that feed it; within a
    // round that's top-to-bottom order
    return rounds.map(r => ({ name: roundName(r), matchups: columns.get(r) }));
  };

  const listRounds = data.listRounds ?? [];
  const bracketRounds = data.rounds.map(r => r.number).filter(n => !listRounds.includes(n));
  const lastRound = Math.max(...bracketRounds);
  const champion = [...byId.values()].find(m => m.round === lastRound);
  if (!champion) return null;

  if (data.regionRound) {
    const regionRounds = bracketRounds.filter(n => n <= data.regionRound);
    const finalRounds = bracketRounds.filter(n => n > data.regionRound);
    const regionalFinals = collect(champion, [data.regionRound])[0].matchups;
    t.sections = regionalFinals.map(top => ({
      name: data.regions.find(r => r.id === top.region)?.title || "Region",
      rounds: collect(top, regionRounds),
    }));
    t.finals = { name: roundName(finalRounds[0]), rounds: collect(champion, finalRounds) };
  } else {
    const split = splitInHalves(collect(champion, bracketRounds));
    t.sections = split.sections;
    t.finals = split.finals;
  }

  // First Four and similar: a list above the bracket
  for (const number of listRounds) {
    const games = [...byId.values()].filter(m => m.round === number);
    if (games.length) t.lists.push({ name: roundName(number), matchups: games });
  }
  return t;
}

// ---------- Soccer cups ----------

// ESPN's names for knockout rounds, first to last
const KNOCKOUT_ROUNDS = ["first-round", "second-round", "third-round", "fourth-round", "fifth-round",
  "sixth-round", "round-of-64", "round-of-32", "knockout-round-playoffs", "round-of-16",
  "quarterfinals", "semifinals", "final"];
const GROUP_ROUNDS = ["group-stage", "league-phase", "league-stage", "group-play"];

const titleCase = slug => slug.split("-").map(w => w[0]?.toUpperCase() + w.slice(1)).join(" ")
  .replace("Round Of", "Round of").replace("3rd Place Match", "Third-Place Match");

async function cupTournament(def, year, name = def.name) {
  const path = `soccer/${def.espn}`;
  const months = def.months ?? monthsOf(def);
  const games = await gamesInMonths(path, months, year, "", lookAhead());
  if (!games.length) return null;
  const t = emptyTournament(name);

  const roundKey = g => g.slug || (g.roundTitle || "").toLowerCase().replace(/\s+/g, "-");
  const byRound = new Map();
  for (const g of games) {
    const key = roundKey(g);
    if (!byRound.has(key)) byRound.set(key, []);
    byRound.get(key).push(g);
  }

  // The competition's rounds in order, from ESPN's calendar for it (e.g.
  // "Third Round", "Fourth Round", … "Final"), so rounds still to come show too
  const calendar = await roundCalendar(path, months, year);
  const knockoutKeys = (calendar.length ? calendar.map(c => c.key) : KNOCKOUT_ROUNDS)
    .filter(key => KNOCKOUT_ROUNDS.includes(key) || (/round|final/.test(key) && !/place|prelim|play-in|qualif/.test(key)))
    .filter(key => !GROUP_ROUNDS.includes(key));
  const label = key => calendar.find(c => c.key === key)?.name ?? titleCase(key);

  // Knockout rounds: ties (one game, or two legs) between the same teams
  let knockout = knockoutKeys.map(key => {
    const ties = new Map();
    for (const g of (byRound.get(key) ?? []).filter(g => !g.tbd)) {
      const pair = [g.home.id, g.away.id].sort().join("-");
      if (!ties.has(pair)) ties.set(pair, []);
      ties.get(pair).push(g);
    }
    return { key, name: label(key), matchups: [...ties.values()].map(tieMatchup) };
  });
  // Start at the first round that has games (the calendar may list rounds ESPN has no games for)
  const firstPlayed = knockout.findIndex(r => r.matchups.length);
  knockout = firstPlayed === -1 ? [] : knockout.slice(firstPlayed);

  // How many ties each round has: the ones known, or half the round before
  // (the playoff round feeds the Round of 16 one team per tie, so no halving there)
  knockout.forEach((r, i) => {
    const before = knockout[i - 1];
    r.size = r.matchups.length || (before
      ? (before.key === "knockout-round-playoffs" ? before.size : Math.ceil(before.size / 2)) : 0);
  });

  // Big early rounds (more than 16 ties) are lists; the bracket starts after them
  const firstBracket = knockout.findIndex(r => r.size <= 16);
  for (const r of knockout.slice(0, firstBracket === -1 ? knockout.length : firstBracket)) {
    t.lists.push({ name: r.name, games: r.matchups.flatMap(m => m.games) });
  }
  const bracket = firstBracket === -1 ? [] : arrangeRounds(knockout.slice(firstBracket)
    .map(r => ({ name: r.name, matchups: r.matchups, size: r.size })), { drawn: true });
  if (bracket.length) {
    const split = splitInHalves(bracket, "Final");
    t.sections = split.sections;
    t.finals = split.finals;
  }

  // Group stage: ESPN's tables for the competition
  if (GROUP_ROUNDS.some(k => byRound.has(k)) && !def.leaguePhase) {
    t.groups = await groupTables(path, year);
  }
  if (def.leaguePhase) t.leagueLink = true;

  // Everything else (third-place match, play-in rounds…): lists
  for (const [key, list] of byRound) {
    if (knockoutKeys.includes(key) || GROUP_ROUNDS.includes(key)) continue;
    t.lists.push({ name: label(key || "other-games"), games: list });
  }
  return t;
}

// A competition's rounds from ESPN's calendar: [{ key: "fifth-round", name: "Fifth Round" }]
async function roundCalendar(path, months, year) {
  const two = n => String(n).padStart(2, "0");
  const [y, m] = months[0];
  const data = await cachedJSON(`${BASE}/${path}/scoreboard?dates=${year + y}${two(m)}&limit=1000`)
    .catch(() => null);
  const entries = data?.leagues?.[0]?.calendar?.[0]?.entries ?? [];
  // ("Rd of 16" in the calendar is "round-of-16" on the games)
  return entries.map(e => {
    const name = e.label.replace(/^Rd\b/, "Round");
    return { key: name.toLowerCase().replace(/\s+/g, "-"), name };
  });
}

// Group tables from ESPN's standings for a competition
async function groupTables(path, year) {
  const data = await getJSON(`https://site.api.espn.com/apis/v2/sports/${path}/standings?season=${year}`)
    .catch(() => null);
  const groups = [];
  const walk = node => {
    const entries = node.standings?.entries;
    if (entries?.length) {
      const value = (e, type) => e.stats.find(s => s.type === type || s.name === type)?.displayValue ?? "";
      groups.push({
        name: node.name ?? "",
        columns: ["GP", "W", "D", "L", "GD", "PTS"],
        rows: entries
          .map(e => ({
            team: { id: e.team.id, name: e.team.displayName, shortName: e.team.shortDisplayName ?? e.team.displayName,
                    logo: e.team.logos?.[0]?.href ?? "" },
            rank: Number(value(e, "rank")) || 99,
            values: ["gamesplayed", "wins", "ties", "losses", "pointdifferential", "points"].map(t => value(e, t)),
          }))
          .sort((a, b) => a.rank - b.rank),
      });
    }
    (node.children ?? []).forEach(walk);
  };
  if (data) walk(data);
  return groups;
}

// ---------- Tournaments found by their ESPN label ----------

// Round names, in the order they're played
const ROUND_ORDER = [/play-?in|first four|opening/i, /1st round|first round/i, /2nd round|second round/i,
  /3rd round|third round/i, /4th round|fourth round/i, /quarter/i, /semi/i, /final|championship/i];
const roundRank = name => {
  const i = ROUND_ORDER.findIndex(re => re.test(name));
  return i === -1 ? 3.5 : i;
};

async function labeledTournament(league, def, year, eventName) {
  const [from, to] = windowFor(def, year);
  let games;
  if (def.daily) {
    // Busy leagues: about the last two weeks and the next week, day by day
    const start = new Date(Math.max(from, Date.now() - 14 * 86400_000));
    const end = new Date(Math.min(to, Date.now() + 7 * 86400_000));
    games = start <= end ? await gamesOnDays(league.path, start, end, league.scoreboardQuery ?? "") : [];
  } else {
    games = await gamesInMonths(league.path, def.months ?? monthsOf(def), year,
      league.scoreboardQuery ?? "", lookAhead(), from, to);
  }
  games = games.filter(g => g.date >= from && g.date <= to && def.include(g));
  if (!games.length) return null;

  // A plain list (e.g. bowl games): every game, in date order
  if (def.list) {
    const t = emptyTournament(def.name);
    t.lists.push({ name: def.name, games });
    return t;
  }

  // A collection: each event (e.g. "Big Ten Tournament") is its own bracket
  const nameOf = g => g.label.split(" - ")[0].trim();
  const events = new Map();
  for (const g of games) {
    const name = nameOf(g);
    if (!events.has(name)) events.set(name, []);
    events.get(name).push(g);
  }

  if (eventName) {
    const list = events.get(eventName);
    return list ? eventBracket(eventName, list) : null;
  }

  const t = emptyTournament(def.name);
  t.events = [...events.entries()]
    .map(([name, list]) => {
      const one = eventBracket(name, list);
      describe(one);
      return { key: name, name, status: one.status, state: one.state, start: one.start,
               teams: [...new Set(list.flatMap(g => [g.home.id, g.away.id]))] };
    })
    // being played first, then coming up, then finished
    .sort((a, b) => ({ in: 0, pre: 1, post: 2 }[a.state] - { in: 0, pre: 1, post: 2 }[b.state])
      || a.start - b.start);
  t.start = new Date(Math.min(...games.map(g => g.date)));
  return t;
}

// One event's games as a bracket (round from the label's last part, e.g.
// "Big Ten Tournament - Quarterfinal"), or a list if it has no rounds
function eventBracket(name, games) {
  const t = emptyTournament(name);
  const roundOf = g => (g.label.split(" - ")[1] ?? "").trim();
  if (!games.some(roundOf)) {
    t.lists.push({ name, games });
    return t;
  }
  const rounds = new Map();
  for (const g of games) {
    const round = roundOf(g) || "Games";
    if (!rounds.has(round)) rounds.set(round, []);
    rounds.get(round).push(g);
  }
  const ordered = [...rounds.entries()]
    .sort((a, b) => roundRank(a[0]) - roundRank(b[0]) || a[1][0].date - b[1][0].date)
    .map(([round, list]) => ({ name: round, matchups: list.filter(g => !g.tbd).map(gameMatchup) }));
  // Make sure it ends with a final (one box), even before it's set
  let count = ordered.at(-1).matchups.length;
  while (count > 1) {
    count = Math.ceil(count / 2);
    ordered.push({ name: { 1: "Final", 2: "Semifinals", 4: "Quarterfinals" }[count] ?? "Next Round", matchups: [] });
  }
  const split = splitInHalves(arrangeRounds(ordered), "Final");
  t.sections = split.sections;
  t.finals = split.finals;
  return t;
}

// ---------- NBA Cup ----------

async function nbaCupTournament(league, def, year) {
  const games = (await gamesInMonths(league.path, def.months, year, "", lookAhead()))
    .filter(g => /NBA Cup/.test(g.label));
  if (!games.length) return null;
  const t = emptyTournament(def.name);
  const seeds = await playoffSeeds(league, year);

  // Group play: teams that played each other belong to the same group
  const groupGames = games.filter(g => /Group/.test(g.label) && !g.tbd);
  const groupOf = new Map();
  const find = id => (groupOf.get(id) === id || !groupOf.has(id) ? id : find(groupOf.get(id)));
  for (const g of groupGames) {
    const a = find(g.home.id), b = find(g.away.id);
    groupOf.set(a, a); groupOf.set(b, a);
  }
  const groups = new Map();
  for (const g of groupGames) {
    for (const team of [g.home, g.away]) {
      const root = find(team.id);
      if (!groups.has(root)) groups.set(root, new Map());
      const table = groups.get(root);
      if (!table.has(team.id)) table.set(team.id, { team, w: 0, l: 0, pd: 0 });
    }
    if (g.state !== "post") continue;
    for (const [us, them] of [[g.home, g.away], [g.away, g.home]]) {
      const row = groups.get(find(us.id)).get(us.id);
      if (us.winner) row.w++; else row.l++;
      row.pd += (Number(us.score) || 0) - (Number(them.score) || 0);
    }
  }
  const conferenceName = ["East", "West"];
  const counters = [0, 0];
  t.groups = [...groups.values()]
    .map(table => [...table.values()].sort((a, b) => b.w - a.w || b.pd - a.pd))
    .map(rows => ({ rows, conference: seeds[rows[0].team.id]?.conference ?? 0 }))
    .sort((a, b) => a.conference - b.conference)
    .map(({ rows, conference }) => ({
      name: `${conferenceName[conference]} Group ${"ABC"[counters[conference]++] ?? ""}`,
      columns: ["W", "L", "PD"],
      rows: rows.map(r => ({ team: r.team, values: [r.w, r.l, r.pd > 0 ? `+${r.pd}` : r.pd] })),
    }));

  // Knockout rounds
  const rounds = [
    { name: "Quarterfinals", matchups: games.filter(g => /Quarterfinal/.test(g.label) && !g.tbd).map(gameMatchup), size: 4 },
    { name: "Semifinals", matchups: games.filter(g => /Semifinal/.test(g.label) && !g.tbd).map(gameMatchup), size: 2 },
    { name: "Championship", matchups: games.filter(g => /Championship/.test(g.label) && !g.tbd).map(gameMatchup), size: 1 },
  ];
  t.sections = [{ name: "", rounds: arrangeRounds(rounds) }];
  t.lists.push({ name: "Group Play", games: groupGames, hidden: true });
  return t;
}

// ---------- USA Soccer: the national teams' competitions ----------

// A made-up definition for one competition the national teams are in
function nationalDef(slug, name) {
  return { id: slug, name, source: "cup", espn: slug,
           when: [[0, 1, 1], [1, 12, 31]], months: null };
}

// The competitions (other than friendlies) either national team has a game
// in from about two months ago to two months ahead
async function nationalCompetitions(league, now) {
  const teams = await fetchTeams(league);
  const schedules = await Promise.all(teams.flatMap(team => {
    const url = `${BASE}/${league.path}/teams/${team.id}/schedule`;
    return [cachedJSON(url).catch(() => null), cachedJSON(`${url}?fixture=true`).catch(() => null)];
  }));
  const found = new Map();
  for (const event of schedules.flatMap(s => s?.events ?? [])) {
    const date = new Date(event.date);
    if (Math.abs(date - now) > 60 * 86400_000) continue;
    const slug = event.league?.slug ?? "";
    if (!slug || /friendly/.test(slug)) continue;
    const year = event.season?.year ?? date.getFullYear();
    const key = `${slug}-${year}`;
    if (!found.has(key)) {
      const name = event.league?.abbreviation || event.league?.name || slug;
      found.set(key, { def: { ...nationalDef(slug, name), months: competitionMonths(date) }, year, key, dates: [] });
    }
    found.get(key).dates.push(date);
  }
  // The months to read: from two months before the US's first game to one after its last
  for (const entry of found.values()) {
    const first = new Date(Math.min(...entry.dates)), last = new Date(Math.max(...entry.dates));
    entry.def.months = monthsBetween(entry.year, new Date(first.getFullYear(), first.getMonth() - 2, 1),
                                     new Date(last.getFullYear(), last.getMonth() + 1, 1));
  }
  return [...found.values()];
}

function competitionMonths(date) {
  return [[0, date.getMonth() + 1]];
}

function monthsBetween(year, from, to) {
  const months = [];
  for (let d = new Date(from); d <= to; d.setMonth(d.getMonth() + 1)) {
    months.push([d.getFullYear() - year, d.getMonth() + 1]);
  }
  return months;
}
