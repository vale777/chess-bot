// lichess.org public API (read-only, CORS-enabled). Docs: https://lichess.org/api#tag/Games
const BASE = "https://lichess.org/api";

// Standard chess only; variants (Chess960, crazyhouse, ...) are left out like on chess.com.
const PERF_TYPES = "ultraBullet,bullet,blitz,rapid,classical,correspondence";

// lichess speeds mapped onto the chess.com time classes, so one set of filters fits both.
const SPEED_TO_CLASS = {
  ultraBullet: "bullet",
  bullet: "bullet",
  blitz: "blitz",
  rapid: "rapid",
  classical: "rapid",
  correspondence: "daily",
};

async function getNdjson(url) {
  const res = await fetch(url, { headers: { Accept: "application/x-ndjson" } });
  if (res.status === 404) throw new Error("Player not found on lichess");
  if (res.status === 429) throw new Error("lichess rate limit hit, wait a minute and retry");
  if (!res.ok) throw new Error(`lichess API error ${res.status}`);
  const text = await res.text();
  return text
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

const userPath = (username) => `${BASE}/games/user/${encodeURIComponent(username.trim())}`;

/** "YYYY-MM" of the player's first standard game, or null if they have none. */
export async function fetchFirstMonth(username) {
  const [first] = await getNdjson(`${userPath(username)}?max=1&sort=dateAsc&moves=false&perfType=${PERF_TYPES}`);
  if (!first) return null;
  const d = new Date(first.createdAt);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function playerName(p) {
  if (p?.user?.name) return p.user.name;
  if (p?.aiLevel) return `Stockfish level ${p.aiLevel}`;
  return "Anonymous";
}

function outcomeOf(g, myColor) {
  if (g.winner) return g.winner === (myColor === "w" ? "white" : "black") ? "win" : "loss";
  return "draw";
}

/** Normalize one lichess API game into the app's game shape, from `username`'s perspective. */
export function normalizeGame(g, username) {
  const me = username.trim().toLowerCase();
  const myColor = g.players.white?.user?.id === me || g.players.white?.user?.name?.toLowerCase() === me ? "w" : "b";
  const mine = myColor === "w" ? g.players.white : g.players.black;
  const opp = myColor === "w" ? g.players.black : g.players.white;
  const outcome = outcomeOf(g, myColor);
  const timeControl = g.clock
    ? `${g.clock.initial}+${g.clock.increment}`
    : g.daysPerTurn
      ? `1/${g.daysPerTurn * 86400}`
      : "-";
  const acc = (p) => p?.analysis?.accuracy;
  return {
    id: `li-${g.id}`,
    source: "lichess",
    url: `https://lichess.org/${g.id}${myColor === "b" ? "/black" : ""}`,
    pgn: g.pgn,
    rules: "chess",
    timeClass: SPEED_TO_CLASS[g.speed] ?? g.speed,
    timeControl,
    rated: g.rated,
    endTime: Math.round((g.lastMoveAt ?? g.createdAt) / 1000),
    myColor,
    me: { name: playerName(mine), rating: mine?.rating ?? null, result: outcome },
    opp: { name: playerName(opp), rating: opp?.rating ?? null, result: outcome === "win" ? "loss" : outcome === "loss" ? "win" : "draw" },
    outcome,
    siteAccuracy: acc(mine) != null && acc(opp) != null ? { me: acc(mine), opp: acc(opp) } : null,
  };
}

const UNPLAYED = new Set(["aborted", "noStart", "created", "started"]);

/** All finished standard games of one month ("YYYY-MM", UTC), newest first. */
export async function fetchMonth(month, username) {
  const [y, m] = month.split("-").map(Number);
  const since = Date.UTC(y, m - 1, 1);
  const until = Date.UTC(y, m, 1) - 1;
  const games = await getNdjson(
    `${userPath(username)}?since=${since}&until=${until}&perfType=${PERF_TYPES}` +
      `&pgnInJson=true&accuracy=true&clocks=false&evals=false&opening=false&literate=false`
  );
  return games
    .filter((g) => g.variant === "standard" && g.pgn && !UNPLAYED.has(g.status))
    .map((g) => normalizeGame(g, username));
}
