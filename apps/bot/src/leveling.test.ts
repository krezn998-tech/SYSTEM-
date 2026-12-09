import { describe, expect, it } from "vitest";
import { formatLevelUpMessage } from "./leveling.js";

describe("level-up message formatting", () => {
  it("replaces all supported placeholders", () => {
    expect(formatLevelUpMessage(
      "مبروك {user} ({username}) وصلت إلى لفل {level} مع {xp} XP",
      "12345678901234567",
      "صاحبنا",
      5,
      250
    )).toBe("مبروك <@12345678901234567> (صاحبنا) وصلت إلى لفل 5 مع 250 XP");
  });
});
