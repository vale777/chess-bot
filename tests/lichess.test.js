import { describe, it, expect } from "vitest";
import { normalizeGame } from "../src/lichess.js";

const base = {
  id: "abcd1234",
  rated: true,
  variant: "standard",
  speed: "classical",
  createdAt: 1_700_000_000_000,
  lastMoveAt: 1_700_000_600_000,
  status: "resign",
  clock: { initial: 1800, increment: 20 },
  pgn: "1. e4 e5 *",
  players: {
    white: { user: { name: "Opp", id: "opp" }, rating: 1700, analysis: { accuracy: 81 } },
    black: { user: { name: "Me", id: "me" }, rating: 1650, analysis: { accuracy: 88 } },
  },
  winner: "black",
};

describe("lichess normalizeGame", () => {
  it("maps a game to the app shape from the player's side", () => {
    const g = normalizeGame(base, "ME");
    expect(g).toMatchObject({
      id: "li-abcd1234",
      source: "lichess",
      url: "https://lichess.org/abcd1234/black",
      timeClass: "rapid", // classical has no chess.com counterpart
      timeControl: "1800+20",
      endTime: 1_700_000_600,
      myColor: "b",
      outcome: "win",
      me: { name: "Me", rating: 1650 },
      opp: { name: "Opp", rating: 1700 },
      siteAccuracy: { me: 88, opp: 81 },
    });
  });

  it("handles draws, correspondence and AI opponents", () => {
    const g = normalizeGame(
      { ...base, speed: "correspondence", clock: undefined, daysPerTurn: 3, winner: undefined, status: "draw",
        players: { white: { user: { name: "me", id: "me" }, rating: 1500 }, black: { aiLevel: 4 } } },
      "me"
    );
    expect(g).toMatchObject({ timeClass: "daily", outcome: "draw", myColor: "w", siteAccuracy: null });
    expect(g.opp).toMatchObject({ name: "Stockfish level 4", rating: null });
  });
});
