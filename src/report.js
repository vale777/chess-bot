// Everything the UI shows for one analyzed game, derived from the stored engine output.
// Recomputed on every view, so improvements to the formulas apply to old analyses too.
import { scoreGame } from "./metrics.js";
import { classifyGame, countLabels } from "./classify.js";
import { loadBook, bookDepth } from "./openings.js";

export function ratingsOf(game) {
  // Anonymous lichess opponents have no rating; fall back to the model's neutral 1500.
  const me = game.me.rating ?? 1500;
  const opp = game.opp.rating ?? 1500;
  return game.myColor === "w" ? { w: me, b: opp } : { w: opp, b: me };
}

export async function buildReport(game, analysis) {
  const ratings = ratingsOf(game);
  const scored = scoreGame(analysis.evals, analysis.firstMover, ratings);
  const book = await loadBook();
  const { depth: bookPlies, opening } = bookDepth(book, analysis.moves.map((m) => m.after), analysis.startFen);
  const labels = classifyGame(analysis, scored, ratings, bookPlies);
  const counts = countLabels(labels, scored);
  return { scored, labels, counts, opening, ratings, hasGreat: (analysis.version ?? 1) >= 2 };
}
