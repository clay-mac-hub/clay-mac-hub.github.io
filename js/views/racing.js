// racing.js — Formula 1.
// The league screen ("#league/f1") shows the latest race weekend, the next
// race, the drivers' and constructors' championships and the season's
// calendar. "#league/f1/20260306" shows one race weekend from the calendar.
// Also makes the small card on the Scores tab during a race weekend.

import { fetchRaceCalendar, fetchRace, fetchRacingStandings, smallLogo } from "../data/espn.js";
import { tournamentDates } from "./golf.js";
import { backButton, stillOn, isRefreshing, markUpdated,
         wireShowAll, rememberExpanded } from "../ui.js";

// How many drivers show before "Show all"
const SHORT_LIST = 10;

export async function racingScreen(screen, league, espnDay) {
  const here = location.hash;
  const refreshing = isRefreshing();
  if (!refreshing) {
    screen.innerHTML = `
      <div class="toolbar">${backButton("Back")}<span></span></div>
      <div class="card dim">Loading ${league.name}…</div>`;
  }

  let calendar, race, standings = null;
  try {
    calendar = await fetchRaceCalendar(league);
    // Coming from the calendar: that race. Otherwise the latest one.
    const shown = espnDay ? { espnDay } : latestRace(calendar);
    [race, standings] = await Promise.all([
      shown ? fetchRace(league, shown.espnDay) : null,
      espnDay ? null : fetchRacingStandings(league).catch(() => null),
    ]);
  } catch {
    // A failed refresh keeps the old info; a failed first load shows a note
    if (stillOn(here) && !refreshing) {
      screen.innerHTML = `
        <div class="toolbar">${backButton("Back")}<span></span></div>
        <div class="card dim">Couldn't load ${league.name}. Check your connection.</div>`;
    }
    return;
  }
  if (!stillOn(here)) return;

  const next = calendar.find(r => r.start > Date.now());
  const showNext = !espnDay && next && race?.state === "post";

  const reopenLists = rememberExpanded(screen);
  screen.innerHTML = `
    <div class="toolbar">${backButton("Back")}
      <span class="dim small">${standings?.season ?? ""}</span></div>
    ${race ? raceWeekend(race) : `<div class="card empty"><p class="dim">No race found.</p></div>`}
    ${showNext ? nextRaceCard(next) : ""}
    ${standings ? driverStandings(standings) + constructorStandings(standings) : ""}
    ${espnDay ? "" : seasonCalendar(league, calendar)}`;
  reopenLists();
  wireShowAll(screen);
  markUpdated();
}

// The race weekend going on now, or else the last one finished (or, before
// the season starts, the first one)
function latestRace(calendar) {
  const now = Date.now();
  const current = calendar.find(r => r.start <= now && now <= r.end.getTime() + 12 * 3600_000);
  if (current) return current;
  const finished = calendar.filter(r => r.end < now);
  return finished.at(-1) ?? calendar[0];
}

// ---------- One race weekend ----------

function raceWeekend(race) {
  // The race result, or (before the race) the latest session with times
  const raceSession = race.sessions.find(s => s.name === "Race");
  const withResults = race.sessions.filter(s => s.state !== "pre" && s.results.length);
  const featured = raceSession?.state !== "pre" ? raceSession : withResults.at(-1);

  return `
    <div class="card tournament">
      <div class="tournament-name">${race.name}</div>
      ${statusLine(race)}
      <div class="dim small">${[race.circuit, race.city].filter(Boolean).join(" · ")}</div>
      <div class="dim small">${tournamentDates(race)}</div>
    </div>
    ${featured ? sessionResults(featured) : ""}
    ${weekendSchedule(race)}`;
}

// "LIVE Race", "FINAL Won by George Russell" or "NEXT Starts Fri, Mar 6"
function statusLine(race) {
  const live = race.sessions.find(s => s.state === "in");
  if (live) {
    return `<div class="game-row"><span class="badge live">LIVE</span><span>${live.name}</span></div>`;
  }
  if (race.state === "post") {
    const winner = race.sessions.find(s => s.name === "Race")?.results[0];
    return `<div class="game-row"><span class="badge">FINAL</span>
      <span class="dim">${winner ? `Won by ${winner.name}` : "Finished"}</span></div>`;
  }
  const next = race.sessions.find(s => s.state === "pre");
  const when = (next?.date ?? race.start).toLocaleDateString(undefined,
    { weekday: "short", month: "short", day: "numeric" });
  return `<div class="game-row"><span class="badge">NEXT</span>
    <span>${next ? `${next.name} ${when}` : `Starts ${when}`}</span></div>`;
}

// The finishing order of one session
function sessionResults(session) {
  const rows = session.results.map((driver, i) => `
    <tr class="${i >= SHORT_LIST ? "extra" : ""} ${driver.winner ? "fav" : ""}">
      <td class="pos">${driver.position}</td>
      <td class="team-cell">
        ${driver.flag ? `<img class="flag" src="${smallLogo(driver.flag, 40)}" alt="" loading="lazy">` : ""}
        <span>${driver.name}</span>
      </td>
    </tr>`).join("");

  return `
    <div class="section">
      <h2 class="section-title">${session.name}
        <span class="dim small">${session.state === "in" ? "Running order" : "Result"}</span></h2>
      <div class="card standings">
        <table><tbody>${rows}</tbody></table>
      </div>
      ${session.results.length > SHORT_LIST
        ? `<button class="button-link show-all">Show all ${session.results.length} drivers</button>` : ""}
    </div>`;
}

// Every session of the weekend: when it is (your time) and who was fastest
function weekendSchedule(race) {
  const rows = race.sessions.map(session => {
    const when = session.date.toLocaleString(undefined,
      { weekday: "short", hour: "numeric", minute: "2-digit" });
    const right =
      session.state === "in" ? `<span class="badge live">LIVE</span>` :
      session.state === "post" && session.results[0] ? `<span class="dim">${session.results[0].shortName}</span>` :
      `<span class="dim">${when}</span>`;
    return `
      <li class="game-row">
        <span>${session.name}</span>
        <span class="right">${right}</span>
      </li>`;
  }).join("");

  return `
    <div class="section">
      <h2 class="section-title">Weekend Schedule</h2>
      <ul class="list">${rows}</ul>
      <p class="dim note">Finished sessions show the fastest driver (the winner, for races).</p>
    </div>`;
}

function nextRaceCard(next) {
  return `
    <div class="section">
      <h2 class="section-title">Next Race</h2>
      <ul class="list">
        <li><a class="row-link" href="#league/f1/${next.espnDay}">${next.name}
          <span class="dim right">${tournamentDates(next)} ›</span></a></li>
      </ul>
    </div>`;
}

// ---------- Championships ----------

function driverStandings({ drivers }) {
  if (!drivers.length) return "";
  const rows = drivers.map((driver, i) => `
    <tr class="${i >= SHORT_LIST ? "extra" : ""}">
      <td class="pos">${driver.rank}</td>
      <td class="team-cell">
        ${driver.flag ? `<img class="flag" src="${smallLogo(driver.flag, 40)}" alt="" loading="lazy">` : ""}
        <span>${driver.name}</span>
      </td>
      <td><strong>${driver.points}</strong></td>
    </tr>`).join("");

  return `
    <div class="section">
      <h2 class="section-title">Drivers' Championship</h2>
      <div class="card standings">
        <table>
          <thead><tr><th></th><th class="group-name">Driver</th><th>PTS</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${drivers.length > SHORT_LIST
        ? `<button class="button-link show-all">Show all ${drivers.length} drivers</button>` : ""}
    </div>`;
}

function constructorStandings({ constructors }) {
  if (!constructors.length) return "";
  const rows = constructors.map(team => `
    <tr>
      <td class="pos">${team.rank}</td>
      <td class="team-cell">
        <span class="team-swatch" style="background: ${team.color || "var(--text-dim)"}"></span>
        <span>${team.name}</span>
      </td>
      <td><strong>${team.points}</strong></td>
    </tr>`).join("");

  return `
    <div class="section">
      <h2 class="section-title">Constructors' Championship</h2>
      <div class="card standings">
        <table>
          <thead><tr><th></th><th class="group-name">Team</th><th>PTS</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
}

// ---------- Season calendar ----------

function seasonCalendar(league, calendar) {
  const now = Date.now();
  const nextIndex = calendar.findIndex(r => r.end > now);
  const rows = calendar.map((race, i) => `
    <li class="${i === nextIndex ? "fav" : ""}">
      <a class="row-link" href="#league/${league.id}/${race.espnDay}">
        <span><span class="dim small">${i + 1}</span>&nbsp; ${race.name}</span>
        <span class="dim right">${i === nextIndex ? "Next · " : ""}${tournamentDates(race)} ›</span>
      </a>
    </li>`).join("");

  return `
    <div class="section">
      <h2 class="section-title">Season Calendar</h2>
      <ul class="list calendar">${rows}</ul>
    </div>`;
}

// ---------- Scores tab ----------

// The calendar race whose weekend includes the given day (your time), if any
export function raceOn(calendar, day) {
  const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  return calendar.find(r => r.start < dayEnd && r.end >= day) ?? null;
}

// A small card for the Scores tab: the race, its status and the top 3 of
// the latest session. Tap for everything.
export function raceSummaryCard(league, race, espnDay) {
  const latest = race.sessions.filter(s => s.state !== "pre" && s.results.length).at(-1);
  const top = (latest?.results ?? []).slice(0, 3).map(driver => `
    <div class="golf-line">
      <span class="dim pos">${driver.position}</span>
      <span class="name">${driver.name}</span>
    </div>`).join("");

  return `
    <div class="section">
      <h2 class="section-title"><a href="#league/${league.id}">${league.name} <span class="chevron">›</span></a></h2>
      <div class="card tournament tappable" onclick="location.hash = '#league/${league.id}/${espnDay}'">
        <div class="tournament-name">${race.name}</div>
        ${statusLine(race)}
        ${top ? `<div class="dim small">${latest.name}</div><div class="golf-top">${top}</div>` : ""}
        <div class="button-link small see-all">Full results ›</div>
      </div>
    </div>`;
}
