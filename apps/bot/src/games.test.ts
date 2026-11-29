import { describe, expect, it } from "vitest";
import { assignMafiaRoles } from "./games.js";

describe("Mafia roles", () => {
  it("keeps the minimum-size game playable with one of each core role", () => {
    const players = Array.from({ length: 4 }, (_, index) => ({
      id: String(index),
      name: `Player ${index}`,
      role: "villager" as const,
      alive: true
    }));

    assignMafiaRoles(players);

    expect(players.filter((player) => player.role === "mafia")).toHaveLength(1);
    expect(players.filter((player) => player.role === "doctor")).toHaveLength(1);
    expect(players.filter((player) => player.role === "detective")).toHaveLength(1);
    expect(players.filter((player) => player.role === "villager")).toHaveLength(1);
  });

  it("assigns the extended role set without dropping players", () => {
    const players = Array.from({ length: 8 }, (_, index) => ({
      id: String(index),
      name: `Player ${index}`,
      role: "villager" as const,
      alive: true
    }));

    assignMafiaRoles(players);

    expect(players).toHaveLength(8);
    expect(players.filter((player) => player.role === "mafia")).toHaveLength(2);
    expect(players.filter((player) => player.role === "doctor")).toHaveLength(1);
    expect(players.filter((player) => player.role === "detective")).toHaveLength(1);
    expect(players.filter((player) => player.role === "mayor")).toHaveLength(1);
    expect(players.filter((player) => player.role === "spy")).toHaveLength(1);
    expect(players.filter((player) => player.role === "sniper")).toHaveLength(1);
  });
});
