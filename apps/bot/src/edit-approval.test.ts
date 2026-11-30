import { describe, expect, it } from "vitest";
import { appliedEditReport, proposalMessage } from "./edit-approval.js";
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

  it("reports exactly what was applied and the original request", async () => {
    const before = await new Store().getGuild("guild");
    const after = structuredClone(before);
    after.prefixes = ["?"];

    const report = appliedEditReport("غيّر البادئة إلى ?", before, after);

    expect(report).toContain("تمت الموافقة وتطبيق التغييرات");
    expect(report).toContain("غيّر البادئة إلى ?");
    expect(report).toContain("بادئات الأوامر:");
    expect(report).toContain("تم تحديث كل إعدادات المسودة بنجاح");
  });
});
