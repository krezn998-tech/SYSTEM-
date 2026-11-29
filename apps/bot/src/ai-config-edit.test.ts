import { describe, expect, it } from "vitest";
import { rollbackSettings, validateSettingsPatch } from "./ai-config-edit.js";
import { Store } from "./store.js";

describe("AI settings changes", () => {
  it("accepts supported settings and rejects code-related keys", () => {
    expect(validateSettingsPatch({ prefixes: ["?"] })).toEqual({ prefixes: ["?"] });
    expect(() => validateSettingsPatch({ sourceCode: "process.exit()" })).toThrow("غير مسموح");
  });

  it("allows safe edits to saved ticket text without changing its channel or support roles", async () => {
    const current = await new Store().getGuild("guild");
    current.ticketTemplates.push({
      id: "ticket-1",
      name: "الدعم",
      staffRoleIds: ["12345678901234567"],
      welcomeMessage: "أهلًا",
      panelMessage: "افتح تكت",
      catalog: [{ id: "98765432109876543", name: "عام" }],
      categoryId: "98765432109876543",
      buttonLabel: "فتح",
      buttonStyle: "Primary",
      panelChannelId: "23456789012345678",
      panelMessageId: "34567890123456789"
    });

    const patch = validateSettingsPatch({
      ticketTemplates: [{ id: "ticket-1", welcomeMessage: "اكتب المشكلة هنا" }]
    }, current);
    const updated = patch.ticketTemplates?.[0];

    expect(updated?.welcomeMessage).toBe("اكتب المشكلة هنا");
    expect(updated?.staffRoleIds).toEqual(["12345678901234567"]);
    expect(updated?.categoryId).toBe("98765432109876543");
    expect(updated?.panelChannelId).toBe("23456789012345678");
    expect(() => validateSettingsPatch({
      ticketTemplates: [{ id: "ticket-1", categoryId: "different-channel" }]
    }, current)).toThrow("غير مسموحة");
  });

  it("rolls back successive snapshots in order", async () => {
    const store = new Store();
    const original = await store.getGuild("guild");
    const firstSnapshot = JSON.stringify(original);
    original.modules.moderation = false;
    original.aiChangelog.push({ id: "first", source: "owner", description: "disable moderation", at: "2026-01-01", snapshot: firstSnapshot });
    const secondSnapshot = JSON.stringify({ ...original, aiChangelog: undefined });
    original.modules.moderation = true;
    original.aiChangelog.push({ id: "second", source: "owner", description: "enable moderation", at: "2026-01-02", snapshot: secondSnapshot });

    const firstRollback = rollbackSettings(original);
    const secondRollback = rollbackSettings(firstRollback);

    expect(firstRollback.modules.moderation).toBe(false);
    expect(secondRollback.modules.moderation).toBe(true);
  });
});
