// tournament.js — tournaments: the cards at the top of a league page, one
// tournament's page, and the zoomable picture of its whole bracket.
//
// Addresses:
//   #tournament/nba/playoffs-2026              a tournament
//   #tournament/cbb/conference-2026/Big%20Ten…  one event in a collection
//   #bracket/nba/playoffs-2026                 the whole bracket, zoomable

import { getLeague } from "../data/leagues.js";
import { currentTournaments, findTournament, fetchTournament } from "../data/tournaments.js";
import { smallLogo } from "../data/espn.js";
import { isFavorite } from "../store.js";
import { gameCard } from "./scores.js";
import { setTitle, backButton, stillOn, isRefreshing, markUpdated } from "../ui.js";

// ---------- Cards on a league page ----------

// Fill the "Tournaments" area at the top of a league page (if any are on)
export async function showTournamentCards(screen, league) {
  const here = location.hash;
  let cards;
  try {
    const current = await currentTournaments(league);
    const loaded = await Promise.all(current.map(entry =>
      fetchTournament(league, entry).then(t => t && { entry, t }, () => null)));
    cards = loaded.filter(Boolean);
  } catch {
    return;   // the league page works fine without them
  }
  const area = screen.querySelector("#tournaments");
  if (!stillOn(here) || !area || !cards.length) return;

  area.innerHTML = `
    <div class="section first">
      <h2 class="section-title">Tournaments</h2>
      <div class="stack">
        ${cards.map(({ entry, t }) => tournamentCard(league, entry.key, t)).join("")}
      </div>
    </div>`;
}

function tournamentCard(league, key, t) {
  return `
    <a class="card tournament tournament-card" href="#tournament/${league.id}/${encodeURIComponent(key)}">
      <div class="tournament-name">${t.name} <span class="chevron">›</span></div>
      ${statusLine(t)}
    </a>`;
}

// "LIVE Semifinals · 4 teams left", "FINAL Champion: …", "NEXT Starts Sat, Jan 16"
function statusLine(t) {
  const badge = t.state === "in" ? `<span class="badge live">LIVE</span>`
    : t.state === "post" ? `<span class="badge">FINAL</span>`
    : `<span class="badge">NEXT</span>`;
  const logo = t.champion?.logo
    ? `<img class="logo tiny" src="${smallLogo(t.champion.logo, 48)}" alt="">` : "";
  return `<div class="game-row">${badge}${logo}<span class="${t.state === "in" ? "" : "dim"}">${t.status}</span></div>`;
}

// ---------- One tournament ----------

// Which part of each bracket you're looking at, remembered while the app is open
const chosenSection = {};

export async function tournamentScreen(screen, leagueId, key, eventName) {
  const league = getLeague(leagueId);
  if (!league || !key) { location.hash = "#leagues"; return; }
  key = decodeURIComponent(key);
  eventName = eventName ? decodeURIComponent(eventName) : null;

  const here = location.hash;
  const refreshing = isRefreshing();
  if (!refreshing) {
    setTitle(eventName ?? league.name);
    screen.innerHTML = `
      <div class="toolbar">${backButton("Back")}<span></span></div>
      <div class="card dim">Loading tournament…</div>`;
  }

  let t;
  try {
    const entry = await findTournament(league, key);
    t = entry && await fetchTournament(league, entry, eventName);
  } catch {
    if (stillOn(here) && !refreshing) {
      screen.innerHTML = `
        <div class="toolbar">${backButton("Back")}<span></span></div>
        <div class="card dim">Couldn't load this tournament. Check your connection.</div>`;
    }
    return;
  }
  if (!stillOn(here)) return;
  if (!t) {
    screen.innerHTML = `
      <div class="toolbar">${backButton("Back")}<span></span></div>
      <div class="card empty"><p class="dim">This tournament hasn't been scheduled yet.</p></div>`;
    markUpdated();
    return;
  }
  setTitle(t.name);

  // Keep your place when the page refreshes itself
  const scroller = screen.querySelector(".bracket-scroll");
  const scrollLeft = scroller?.scrollLeft ?? 0;

  const parts = [...t.sections, ...(t.finals ? [t.finals] : [])];
  const fav = slot => slot?.team && isFavorite(league.id, slot.team.id);
  if (chosenSection[here] == null || chosenSection[here] >= parts.length) {
    // Start on the part with one of your teams in it
    const withFav = parts.findIndex(p => p.rounds.some(r => r.matchups.some(m => m.teams.some(fav))));
    chosenSection[here] = Math.max(0, withFav);
  }
  const chosen = chosenSection[here];
  const wholeLink = `#bracket/${league.id}/${encodeURIComponent(key)}${eventName ? `/${encodeURIComponent(eventName)}` : ""}`;

  const bracket = parts.length ? `
    <div class="section">
      <div class="bracket-head">
        <h2 class="section-title">Bracket</h2>
        <a class="button-link" href="${wholeLink}">Whole bracket ⤢</a>
      </div>
      ${parts.length > 1 ? `
        <div class="segmented parts">
          ${parts.map((p, i) => `<button class="${i === chosen ? "on" : ""}" data-part="${i}">${p.name || "Bracket"}</button>`).join("")}
        </div>` : ""}
      <div class="bracket-scroll">${bracketHTML(league, parts[chosen].rounds)}</div>
      <p class="dim note">Swipe sideways through the rounds. Tap a matchup for its game.</p>
    </div>` : "";

  screen.innerHTML = `
    <div class="toolbar">${backButton("Back")}<span></span></div>
    <div class="card tournament">
      <div class="tournament-name">${eventName ?? t.name}</div>
      ${statusLine(t)}
    </div>
    ${eventsList(league, key, t)}
    ${bracket}
    ${t.lists.filter(l => !l.hidden).map(list => listSection(league, list)).join("")}
    ${t.groups.map(group => groupTable(league, group)).join("")}
    ${t.leagueLink ? `<a class="card row-link standings-link" href="#league/${league.id}">League phase standings <span class="right">›</span></a>` : ""}`;

  const newScroller = screen.querySelector(".bracket-scroll");
  if (newScroller && refreshing) newScroller.scrollLeft = scrollLeft;
  for (const button of screen.querySelectorAll(".parts button")) {
    button.addEventListener("click", () => {
      chosenSection[here] = Number(button.dataset.part);
      tournamentScreen(screen, leagueId, encodeURIComponent(key), eventName && encodeURIComponent(eventName));
    });
  }
  markUpdated();
}

// A collection (e.g. conference tournaments): one row per event
function eventsList(league, key, t) {
  if (!t.events.length) return "";
  const rows = t.events.map(event => {
    const mine = event.teams.some(id => isFavorite(league.id, id));
    const badge = event.state === "in" ? `<span class="badge live">LIVE</span> ` : "";
    return `
      <li class="${mine ? "fav" : ""}">
        <a class="row-link" href="#tournament/${league.id}/${encodeURIComponent(key)}/${encodeURIComponent(event.key)}">
          <span>${event.name}${mine ? ` <span class="fav-star">★</span>` : ""}</span>
          <span class="dim right small">${badge}${event.status} ›</span>
        </a>
      </li>`;
  }).join("");
  return `
    <div class="section">
      <ul class="list">${rows}</ul>
    </div>`;
}

// ---------- Drawing a bracket ----------

// Rounds side by side; each round's matchups spread out so they line up with
// the matchups they lead to. mirror: rounds run right to left (the right-hand
// side of the whole bracket).
function bracketHTML(league, rounds, mirror = false) {
  const tallest = Math.max(1, ...rounds.map(r => r.matchups.length));
  return `
    <div class="bracket ${mirror ? "mirror" : ""}" style="--rows: ${tallest}">
      ${rounds.map(round => `
        <div class="round">
          <div class="round-name">${round.name}</div>
          <div class="round-games">
            ${round.matchups.map(m => matchupBox(league, m)).join("")}
          </div>
        </div>`).join("")}
    </div>`;
}

// One matchup: two teams (seed, logo, name, score or series wins) and a note
function matchupBox(league, m) {
  const line = (slot, i) => {
    if (!slot) return `<div class="slot empty"><span class="name dim">${m.placeholder ? "TBD" : ""}</span></div>`;
    const result = m.winner == null ? "" : m.winner === i ? "won" : "lost";
    const fav = isFavorite(league.id, slot.team.id) ? "fav" : "";
    return `
      <div class="slot ${result} ${fav}">
        <span class="seed">${slot.seed ?? ""}</span>
        ${slot.team.logo ? `<img class="logo tiny" src="${smallLogo(slot.team.logo, 40)}" alt="" loading="lazy">` : ""}
        <span class="name">${slot.team.shortName ?? slot.team.name}</span>
        <span class="score">${slot.score ?? ""}</span>
      </div>`;
  };
  const open = m.gameId ? `onclick="location.hash = '#game/${league.id}/${m.gameId}'"` : "";
  const teams = m.bye ? [m.teams[0], null] : m.teams;
  return `
    <div class="match ${m.state === "in" ? "live" : ""} ${m.gameId ? "tappable" : ""}" ${open}>
      ${line(teams[0], 0)}
      ${m.bye ? `<div class="slot empty"><span class="name dim">Bye</span></div>` : line(teams[1], 1)}
      ${m.summary ? `<div class="match-note">${m.state === "in" ? `<span class="badge live">LIVE</span> ` : ""}${m.summary}</div>` : ""}
    </div>`;
}

// ---------- Lists and group tables ----------

function listSection(league, list) {
  const isFav = (leagueId, team) => isFavorite(leagueId, team.id);
  const rows = list.games
    ? list.games.map(g => gameCard(league, g, isFav, { showDate: true })).join("")
    : list.matchups.map(m => `<li class="plain">${matchupBox(league, m)}</li>`).join("");
  return `
    <div class="section">
      <h2 class="section-title">${list.name}</h2>
      <ul class="list">${rows}</ul>
    </div>`;
}

function groupTable(league, group) {
  const rows = group.rows.map((row, i) => `
    <tr class="${isFavorite(league.id, row.team.id) ? "fav" : ""}"
        onclick="location.hash = '#team/${league.id}/${row.team.id}'">
      <td class="pos">${i + 1}</td>
      <td class="team-cell">
        ${row.team.logo ? `<img class="logo tiny" src="${smallLogo(row.team.logo, 48)}" alt="" loading="lazy">` : ""}
        <span>${row.team.shortName ?? row.team.name}</span>
      </td>
      ${row.values.map(v => `<td>${v}</td>`).join("")}
    </tr>`).join("");
  return `
    <div class="section">
      <div class="card standings">
        <table>
          <thead><tr><th></th><th class="group-name">${group.name}</th>
            ${group.columns.map(c => `<th>${c}</th>`).join("")}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
}

// ---------- The whole bracket, zoomable ----------

// How far you've zoomed, remembered while the app is open (null = fit to screen)
const zoomFor = {};

export async function wholeBracketScreen(screen, leagueId, key, eventName) {
  const league = getLeague(leagueId);
  if (!league || !key) { location.hash = "#leagues"; return; }
  key = decodeURIComponent(key);
  eventName = eventName ? decodeURIComponent(eventName) : null;
  const here = location.hash;
  const refreshing = isRefreshing();
  if (!refreshing) {
    setTitle("Bracket");
    screen.innerHTML = `
      <div class="toolbar">${backButton("Back")}<span></span></div>
      <div class="card dim">Loading bracket…</div>`;
  }

  let t;
  try {
    const entry = await findTournament(league, key);
    t = entry && await fetchTournament(league, entry, eventName);
  } catch {
    if (stillOn(here) && !refreshing) {
      screen.innerHTML = `
        <div class="toolbar">${backButton("Back")}<span></span></div>
        <div class="card dim">Couldn't load this bracket. Check your connection.</div>`;
    }
    return;
  }
  if (!stillOn(here) || !t) return;
  setTitle(eventName ?? t.name);

  const oldArea = screen.querySelector(".zoom-area");
  const scroll = oldArea ? [oldArea.scrollLeft, oldArea.scrollTop] : null;

  // Left side: the first half of the parts, rounds running right.
  // Right side: the rest, mirrored. The final rounds sit in the middle.
  const half = Math.ceil(t.sections.length / 2);
  const side = (sections, mirror) => sections.length ? `
    <div class="whole-side">
      ${sections.map(s => `
        <div class="whole-part">
          ${s.name ? `<div class="part-name">${s.name}</div>` : ""}
          ${bracketHTML(league, s.rounds, mirror)}
        </div>`).join("")}
    </div>` : "";
  const twoSided = t.sections.length > 1;
  const middle = t.finals ? `
    <div class="whole-middle">
      ${t.finals.rounds.length > 1 ? `<div class="part-name">${t.finals.name}</div>` : ""}
      ${bracketHTML(league, t.finals.rounds)}
      ${t.champion ? `<div class="champion">🏆 ${t.champion.name}</div>` : ""}
    </div>` : "";

  screen.innerHTML = `
    <div class="toolbar">
      ${backButton("Back")}
      <div class="zoom-buttons">
        <button class="button-link" data-zoom="out" aria-label="Zoom out">−</button>
        <button class="button-link" data-zoom="fit">Fit</button>
        <button class="button-link" data-zoom="in" aria-label="Zoom in">+</button>
      </div>
    </div>
    <div class="zoom-area no-pull">
      <div class="whole">
        ${twoSided ? side(t.sections.slice(0, half), false) : side(t.sections, false)}
        ${middle}
        ${twoSided ? side(t.sections.slice(half), true) : ""}
      </div>
    </div>
    <p class="dim note">Pinch or use − and + to zoom. Drag to move around.</p>`;

  const area = screen.querySelector(".zoom-area");
  const whole = screen.querySelector(".whole");
  // Fill the screen down to the tab bar
  area.style.height = `${Math.max(300, window.innerHeight - area.getBoundingClientRect().top - 110)}px`;

  const fit = () => Math.min(1, area.clientWidth / whole.scrollWidth, area.clientHeight / whole.scrollHeight);
  const setZoom = z => {
    zoomFor[here] = Math.min(2, Math.max(0.2, z));
    whole.style.zoom = zoomFor[here];
  };
  setZoom(zoomFor[here] ?? fit());
  if (scroll) [area.scrollLeft, area.scrollTop] = scroll;

  for (const button of screen.querySelectorAll("[data-zoom]")) {
    button.addEventListener("click", () => {
      const z = zoomFor[here];
      setZoom(button.dataset.zoom === "in" ? z * 1.25 : button.dataset.zoom === "out" ? z / 1.25 : fit());
    });
  }
  wirePinch(area, () => zoomFor[here], setZoom);
  markUpdated();
}

// Two-finger pinch to zoom (iPhone sends "gesture" events; others, touches)
function wirePinch(area, getZoom, setZoom) {
  let start = null;
  area.addEventListener("gesturestart", e => { e.preventDefault(); start = getZoom(); });
  area.addEventListener("gesturechange", e => { e.preventDefault(); if (start) setZoom(start * e.scale); });
  area.addEventListener("gestureend", e => { e.preventDefault(); start = null; });

  let distance = null, startZoom = null;
  const gap = touches => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
  area.addEventListener("touchstart", e => {
    if (e.touches.length === 2) { distance = gap(e.touches); startZoom = getZoom(); }
  }, { passive: true });
  area.addEventListener("touchmove", e => {
    if (e.touches.length === 2 && distance && !start) {
      e.preventDefault();
      setZoom(startZoom * gap(e.touches) / distance);
    }
  }, { passive: false });
  area.addEventListener("touchend", () => { distance = null; });
}
