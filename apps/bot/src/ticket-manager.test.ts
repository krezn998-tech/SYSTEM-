import { describe, expect, it } from "vitest";
import { parseTicketCatalog } from "./ticket-manager.js";

describe("ticket template catalog", () => {
  it("parses Arabic labels while requiring unique selectable IDs", () => {
    expect(parseTicketCatalog("support:دعم فني\ncomplaint:شكوى")).toEqual([
      { id: "support", name: "دعم فني" },
      { id: "complaint", name: "شكوى" }
    ]);
    expect(() => parseTicketCatalog("support:دعم فني\nsupport:شكوى")).toThrow("معرّفات فريدة");
  });
});
