import { describe, expect, it } from "vitest";
import type { GuildMember } from "discord.js";
import { profileEmbed } from "./embed.js";

describe("member profile embed", () => {
  it("renders the same card structure for populated and empty activity states", () => {
    const member = {
      communicationDisabledUntilTimestamp: 0,
      displayAvatarURL: () => "https://example.com/avatar.png",
      toString: () => "<@12345678901234567>"
    } as unknown as GuildMember;

    const populated = profileEmbed(member, {
      xp: 250,
      level: 2,
      rank: 3,
      points: 40,
      warningsReceived: 1,
      warningsSent: 4,
      openTickets: 2,
      receivedTickets: 5,
      latestActivity: "تحذير · <@76543210987654321>"
    });
    const empty = profileEmbed(member, {
      xp: 0,
      level: 0,
      rank: 0,
      points: 0,
      warningsReceived: 0,
      warningsSent: 0,
      openTickets: 0,
      receivedTickets: 0
    });

    expect(populated.data.title).toBe("إحصائيات العضو");
    expect(populated.data.thumbnail?.url).toBe("https://example.com/avatar.png");
    expect(populated.data.fields?.some((field) => field.name === "آخر النشاطات")).toBe(true);
    expect(empty.data.description).toContain("المستوى: **0**");
    expect(empty.data.description).toContain("باقي **50 XP** لللفل التالي");
    expect(empty.data.fields?.find((field) => field.name === "آخر النشاطات")?.value).toBe("لا يوجد نشاط بعد");
  });
});
