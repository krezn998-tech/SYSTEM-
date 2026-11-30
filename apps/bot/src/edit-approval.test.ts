import { describe, expect, it } from "vitest";
import { proposalMessage } from "./edit-approval.js";
import { Store } from "./store.js";

describe("AI edit previews", () => {
  it("summarizes changed settings in Arabic", async () => {
    const before = await new Store().getGuild("guild");
    const after = structuredClone(before);
    after.prefixes = ["?"];

    const preview = proposalMessage("غيّر البادئة", before, after);

    expect(preview).toContain("ملخص التعديل بالعربي");
    expect(preview).toContain("بادئات الأوامر:");
    expect(preview).toContain("+");
    expect(preview).toContain("?");
    expect(preview).not.toContain("prefixes:");
  });
});
