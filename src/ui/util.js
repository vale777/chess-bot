export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const fmtPct = (x) => (x === null || x === undefined ? "–" : x.toFixed(1));

export function fmtDate(unix) {
  return new Date(unix * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export const RESULT_LABEL = { win: "Won", loss: "Lost", draw: "Draw" };
export const TIME_ICON = { bullet: "⚡", blitz: "🔥", rapid: "⏱", daily: "☀️" };

export const SOURCE_LABEL = { chesscom: "chess.com", lichess: "lichess" };
export const sourceTag = (src) => `<span class="tag src ${src}">${SOURCE_LABEL[src] ?? esc(src)}</span>`;
export const fmtRating = (r) => (r === null || r === undefined ? "?" : String(r));
