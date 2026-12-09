import { describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "./store.js";

describe("Store", () => {
  it("creates isolated default guild settings", async () => {
    const store = new Store();
    const one = await store.getGuild("guild-one");
    const two = await store.getGuild("guild-two");

    expect(one.guildId).toBe("guild-one");
    expect(two.guildId).toBe("guild-two");
    expect(one.modules.moderation).toBe(true);
    expect(one.prefixes).toEqual(["+"]);
  });

  it("persists settings in the development store", async () => {
    const store = new Store();
    const settings = await store.getGuild("guild");
    settings.modules.tickets = false;
    await store.setGuild(settings);

    expect((await store.getGuild("guild")).modules.tickets).toBe(false);
  });

  it("persists ticket templates across local store restarts", async () => {
    const directory = await mkdtemp(join(tmpdir(), "system-store-"));
    const path = join(directory, "guild-settings.json");
    try {
      const firstStore = new Store(path);
      await firstStore.init();
      const settings = await firstStore.getGuild("guild");
      settings.ticketTemplates.push({
        id: "ticket-template",
        name: "الدعم",
        staffRoleIds: [],
        welcomeMessage: "أهلًا",
        panelMessage: "افتح تكت",
        catalog: [{ id: "help", name: "مساعدة" }],
        buttonLabel: "فتح",
        buttonStyle: "Primary"
      });
      await firstStore.setGuild(settings);

      const restartedStore = new Store(path);
      await restartedStore.init();
      expect((await restartedStore.getGuild("guild")).ticketTemplates[0]?.name).toBe("الدعم");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("calculates XP totals and guild-local ranks", async () => {
    const store = new Store();
    await store.addXp("guild", "first", 30);
    await store.addXp("guild", "second", 60);
    await store.addXp("guild", "first", 40);

    expect(await store.getXp("guild", "first")).toBe(70);
    expect(await store.getRank("guild", "first")).toEqual({ xp: 70, rank: 1 });
    expect(await store.getRank("other-guild", "first")).toEqual({ xp: 0, rank: 0 });
  });

  it("tracks daily and weekly XP leaderboards independently and resets one period at a time", async () => {
    const store = new Store();
    await store.addXp("guild", "first", 10);
    await store.addXp("guild", "second", 20);

    expect((await store.getLevelLeaderboard("guild", "day")).map(({ userId, dayXp }) => [userId, dayXp]))
      .toEqual([["second", 20], ["first", 10]]);
    expect((await store.getLevelLeaderboard("guild", "week")).map(({ userId, weekXp }) => [userId, weekXp]))
      .toEqual([["second", 20], ["first", 10]]);

    await store.resetLevelPeriod("guild", "day");
    expect(await store.getLevelLeaderboard("guild", "day")).toEqual([]);
    expect((await store.getLevelLeaderboard("guild", "week")).map(({ userId, weekXp }) => [userId, weekXp]))
      .toEqual([["second", 20], ["first", 10]]);
  });

  it("tracks guild-local points and returns a ranked leaderboard", async () => {
    const store = new Store();
    await store.addPoints("guild", "first", 1);
    await store.addPoints("guild", "second", 5);
    await store.addPoints("guild", "first", 2);

    expect(await store.getPoints("guild", "first")).toBe(3);
    expect(await store.getPointLeaderboard("guild")).toEqual([
      { guildId: "guild", userId: "second", points: 5 },
      { guildId: "guild", userId: "first", points: 3 }
    ]);
    expect(await store.getPoints("other-guild", "first")).toBe(0);
  });

  it("only applies a pending edit after owner approval", async () => {
    const store = new Store();
    const current = await store.getGuild("guild");
    const proposed = structuredClone(current);
    proposed.modules.tickets = false;
    await store.createPendingEdit({
      id: "proposal",
      guildId: "guild",
      ownerId: "owner",
      request: "disable tickets",
      proposedSettings: proposed,
      createdAt: new Date().toISOString(),
      status: "pending"
    });

    expect((await store.getGuild("guild")).modules.tickets).toBe(true);
    await expect(store.decidePendingEdit("proposal", "other-user", true)).rejects.toThrow("انتهت صلاحية");
    await store.decidePendingEdit("proposal", "owner", true);
    expect((await store.getGuild("guild")).modules.tickets).toBe(false);
  });

  it("rejects a pending edit whose settings belong to another server", async () => {
    const store = new Store();
    const otherGuildSettings = await store.getGuild("other-guild");
    await expect(store.createPendingEdit({
      id: "cross-server-proposal",
      guildId: "guild",
      ownerId: "owner",
      request: "change settings",
      proposedSettings: otherGuildSettings,
      createdAt: new Date().toISOString(),
      status: "pending"
    })).rejects.toThrow("لا تطابق السيرفر المحدد");

    expect((await store.getGuild("guild")).guildId).toBe("guild");
    expect((await store.getGuild("other-guild")).guildId).toBe("other-guild");
  });
});
