// national.js — the USA Soccer screen ("#league/usa").
// The men's and women's national teams: any live game, what's next and the
// latest results, in every competition (friendlies, World Cup, Gold Cup…).
// Tap a team's name for its full schedule.

import { fetchTeams, fetchTeamGames } from "../data/espn.js";
import { gameCard } from "./scores.js";
import { showTournamentCards } from "./tournament.js";
import { backButton, stillOn, isRefreshing, markUpdated } from "../ui.js";

// How many games each list shows
const NEXT_GAMES = 3;
const RECENT_GAMES = 5;

export async function nationalTeamsScreen(screen, league) {
  const here = location.hash;
  const refreshing = isRefreshing();
  if (!refreshing) {
    screen.innerHTML = `
      <div class="toolbar">${backButton("Back")}<span></span></div>
      <div class="card dim">Loading games…</div>`;
  }

  let teams;
  try {
    const list = await fetchTeams(league);
    // One team failing still shows the other
    teams = await Promise.all(list.map(team =>
      fetchTeamGames(league, team.id).then(data => ({ ...data, id: team.id }), () => ({ id: team.id, failed: team.name }))));
    if (teams.every(t => t.failed)) throw new Error("no teams loaded");
  } catch {
    if (stillOn(here) && !refreshing) {
      screen.innerHTML = `
        <div class="toolbar">${backButton("Back")}<span></span></div>
        <div class="card dim">Couldn't load the national teams. Check your connection.</div>`;
    }
    return;
  }
  if (!stillOn(here)) return;

  screen.innerHTML = `
    <div class="toolbar">${backButton("Back")}<span></span></div>
    <div id="tournaments"></div>
    ${teams.map(team => teamSection(league, team)).join("")}`;
  markUpdated();
  // The competitions the teams are in (World Cup, Gold Cup…) go on top
  showTournamentCards(screen, league);
}

function teamSection(league, data) {
  if (data.failed) {
    return `
      <div class="section">
        <h2 class="section-title">${data.failed}</h2>
        <div class="card dim small">Couldn't load this team's games.</div>
      </div>`;
  }

  const { team, games } = data;
  // Shows this team's result (W/L/D) on each finished game
  const isUs = (leagueId, side) => side.id === team.id;
  const card = game => gameCard(league, game, isUs, { showDate: true });

  const live = games.filter(g => g.state === "in");
  const next = games.filter(g => g.state === "pre").slice(0, NEXT_GAMES);
  const recent = games.filter(g => g.state === "post").slice(-RECENT_GAMES).reverse();

  const list = (title, items) => items.length ? `
    <h3 class="sub-title">${title}</h3>
    <ul class="list">${items.map(card).join("")}</ul>` : "";

  return `
    <div class="section">
      <h2 class="section-title">
        <a href="#team/${league.id}/${team.id}">${team.name} <span class="chevron">›</span></a></h2>
      ${list("Live", live)}
      ${list("Next", next)}
      ${list("Results", recent)}
      ${!live.length && !next.length && !recent.length
        ? `<div class="card dim small">No games found.</div>` : ""}
    </div>`;
}
