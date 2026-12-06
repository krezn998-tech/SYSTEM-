import { describe, expect, it } from "vitest";
import { findRolesByName, normalizeRoleName } from "./roles.js";

describe("role name matching", () => {
  it("normalizes whitespace, Arabic diacritics, and alef variants", () => {
    expect(normalizeRoleName("  أَدْمِن   عام  ")).toBe(normalizeRoleName("ادمن عام"));
  });

  it("finds a role with Arabic name variants", () => {
    const role = { id: "1", name: "أدمن عام" } as import("discord.js").Role;
    expect(findRolesByName([role], " ادْمِن  عام ")).toEqual([role]);
  });

  it("returns duplicates instead of silently choosing an ambiguous role", () => {
    const first = { id: "1", name: "VIP" } as import("discord.js").Role;
    const second = { id: "2", name: "vip" } as import("discord.js").Role;
    expect(findRolesByName([first, second], "Vip")).toEqual([first, second]);
  });

  it("matches case-insensitively and ignores presentation whitespace", () => {
    expect(normalizeRoleName("  Head   Admin ")).toBe(normalizeRoleName("head admin"));
  });
});
