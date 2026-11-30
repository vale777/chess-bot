import * as chesscom from "../chesscom.js";
import * as lichess from "../lichess.js";
import { getSettings, saveGame, analyzedIds, getCachedMonth, saveCachedMonth } from "../store.js";
import { esc, fmtDate, fmtPct, fmtRating, sourceTag, RESULT_LABEL, SOURCE_LABEL, TIME_ICON } from "./util.js";

// Kept for the session so going back to the list is instant.
const session = { key: null, months: null, month: null, filter: "all", source: "all" };

const currentMonth = () => {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** All "YYYY-MM" from `first` up to the current month. */
function monthsSince(first) {
  const out = [];
  let [y, m] = first.split("-").map(Number);
  const end = currentMonth();
  for (;;) {
    const label = `${y}-${String(m).padStart(2, "0")}`;
    if (label > end) break;
    out.push(label);
    if (++m > 12) (m = 1), y++;
  }
  return out;
}

/**
 * Month index across both platforms: Map("YYYY-MM" -> { chesscom?: archiveUrl, lichess?: true }).
 * Errors of one platform are collected so the other one still loads.
 */
async function loadMonths(cc, li) {
  const months = new Map();
  const errors = [];
  const add = (label, src, val) => months.set(label, { ...months.get(label), [src]: val });
  await Promise.all([
    cc &&
      chesscom
        .fetchArchives(cc)
        .then((urls) => urls.forEach((u) => add(chesscom.monthLabel(u), "chesscom", u)))
        .catch((e) => errors.push(e.message)),
    li &&
      lichess
        .fetchFirstMonth(li)
        .then((first) => first && monthsSince(first).forEach((mo) => add(mo, "lichess", true)))
        .catch((e) => errors.push(e.message)),
  ]);
  const sorted = new Map([...months].sort((a, b) => (a[0] < b[0] ? 1 : -1)));
  return { months: sorted, errors };
}

/** Months in the past never change, so they're cached; the current month is always refetched. */
async function cached(key, isPast, fetcher) {
  if (isPast) {
    const hit = await getCachedMonth(key);
    if (hit) return hit;
  }
  const games = await fetcher();
  if (isPast) await saveCachedMonth(key, games);
  return games;
}

async function loadMonthGames(month, entry, cc, li) {
  const isPast = month < currentMonth();
  const errors = [];
  const parts = await Promise.all([
    entry.chesscom &&
      cached(entry.chesscom, isPast, () => chesscom.fetchMonth(entry.chesscom, cc)).catch((e) => (errors.push(e.message), [])),
    entry.lichess &&
      cached(`lichess:${li.toLowerCase()}:${month}`, isPast, () => lichess.fetchMonth(month, li)).catch(
        (e) => (errors.push(e.message), [])
      ),
  ]);
  const games = parts.flat().filter(Boolean).sort((a, b) => b.endTime - a.endTime);
  return { games, errors };
}

export async function renderGameList(root) {
  const { username: cc, lichessUsername: li } = await getSettings();
  if (!cc && !li) {
    root.innerHTML = `
      <div class="card empty">
        <h2>Welcome!</h2>
        <p>Enter your chess.com and/or lichess username in <a href="#/settings">Settings</a> to load your games.</p>
      </div>`;
    return;
  }
  const both = cc && li;

  root.innerHTML = `
    <div class="toolbar">
      <select id="month" aria-label="Month"><option>Loading…</option></select>
      <div class="chips" id="filters">
        ${["all", "bullet", "blitz", "rapid", "daily"]
          .map((f) => `<button data-f="${f}" class="chip ${session.filter === f ? "on" : ""}">${f === "all" ? "All" : TIME_ICON[f] + " " + f}</button>`)
          .join("")}
      </div>
      ${
        both
          ? `<div class="chips" id="sources">
        ${["all", "chesscom", "lichess"]
          .map((s) => `<button data-s="${s}" class="chip ${session.source === s ? "on" : ""}">${s === "all" ? "Both sites" : SOURCE_LABEL[s]}</button>`)
          .join("")}
      </div>`
          : ""
      }
    </div>
    <div id="warn"></div>
    <div id="list"><div class="muted pad">Loading games of <b>${esc([cc, li].filter(Boolean).join(" / "))}</b>…</div></div>`;

  const monthSel = root.querySelector("#month");
  const list = root.querySelector("#list");
  const warn = root.querySelector("#warn");
  const showErrors = (errs) =>
    (warn.innerHTML = errs.map((m) => `<div class="card error">${esc(m)}</div>`).join(""));

  const key = `${cc ?? ""}|${li ?? ""}`.toLowerCase();
  if (session.key !== key) Object.assign(session, { key, months: null, month: null });
  if (!both) session.source = "all";

  let months = session.months;
  let monthErrors = [];
  if (!months) {
    ({ months, errors: monthErrors } = await loadMonths(cc, li));
    // Only keep a complete lookup for the session, so a failed platform is retried next time.
    if (!monthErrors.length) session.months = months;
  }
  showErrors(monthErrors);
  if (!months.size) {
    if (monthErrors.length) return (list.innerHTML = "");
    list.innerHTML = `<div class="card empty">No games found for ${esc([cc, li].filter(Boolean).join(" / "))}.</div>`;
    return;
  }
  const labels = [...months.keys()];
  if (!months.has(session.month)) session.month = labels[0];
  monthSel.innerHTML = labels
    .map((mo) => `<option value="${mo}" ${mo === session.month ? "selected" : ""}>${mo}</option>`)
    .join("");

  let games = [];
  const draw = async () => {
    const done = await analyzedIds();
    const shown = games.filter(
      (g) => (session.filter === "all" || g.timeClass === session.filter) && (session.source === "all" || g.source === session.source)
    );
    if (!shown.length) {
      const what = [session.filter === "all" ? "" : session.filter, session.source === "all" ? "" : SOURCE_LABEL[session.source]]
        .filter(Boolean)
        .join(" ");
      list.innerHTML = `<div class="card empty">No ${what ? esc(what) + " " : ""}games this month.</div>`;
      return;
    }
    list.innerHTML = `<ul class="games">${shown.map((g) => gameRow(g, done.has(g.id))).join("")}</ul>`;
  };

  let loadSeq = 0;
  const load = async () => {
    const seq = ++loadSeq;
    list.innerHTML = `<div class="muted pad">Loading ${session.month}…</div>`;
    const r = await loadMonthGames(session.month, months.get(session.month), cc, li);
    if (seq !== loadSeq) return; // a newer month was picked meanwhile
    games = r.games;
    showErrors([...monthErrors, ...r.errors]);
    await draw();
  };

  monthSel.addEventListener("change", () => {
    session.month = monthSel.value;
    load();
  });
  root.querySelector("#filters").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-f]");
    if (!b) return;
    session.filter = b.dataset.f;
    root.querySelectorAll("#filters .chip").forEach((c) => c.classList.toggle("on", c === b));
    draw();
  });
  root.querySelector("#sources")?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-s]");
    if (!b) return;
    session.source = b.dataset.s;
    root.querySelectorAll("#sources .chip").forEach((c) => c.classList.toggle("on", c === b));
    draw();
  });
  list.addEventListener("click", async (e) => {
    const a = e.target.closest("a[data-id]");
    if (!a) return;
    e.preventDefault();
    const g = games.find((x) => x.id === a.dataset.id);
    await saveGame(g);
    location.hash = `#/game/${encodeURIComponent(g.id)}`;
  });

  await load();
}

function gameRow(g, analyzed) {
  const acc = g.siteAccuracy?.me;
  return `
    <li>
      <a href="#/game/${encodeURIComponent(g.id)}" data-id="${esc(g.id)}" class="game-row ${g.outcome}">
        <span class="res">${RESULT_LABEL[g.outcome]}</span>
        <span class="who">
          <span class="piece-dot ${g.myColor}"></span>
          vs <b>${esc(g.opp.name)}</b> <span class="muted">(${fmtRating(g.opp.rating)})</span>
          <small class="muted">${TIME_ICON[g.timeClass] ?? ""} ${esc(g.timeClass)} · ${fmtDate(g.endTime)} · you ${fmtRating(g.me.rating)}</small>
        </span>
        <span class="tags">
          ${sourceTag(g.source)}
          ${analyzed ? `<span class="tag ok">✓ analyzed</span>` : ""}
          ${acc != null ? `<span class="tag" title="${SOURCE_LABEL[g.source]} accuracy">${fmtPct(acc)}%</span>` : ""}
        </span>
      </a>
    </li>`;
}
