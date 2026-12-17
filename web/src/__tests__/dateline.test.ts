import { describe, expect, it } from "vitest";
import { dateline } from "../dateline.ts";

describe("dateline", () => {
  it("reads a Schedule date as the day itself, in whatever time zone the player is", () => {
    expect(dateline("2026-12-17")).toBe("Thursday, December 17");
    expect(dateline("2027-01-01")).toBe("Friday, January 1");
  });
});
