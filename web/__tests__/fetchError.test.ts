import { describe, expect, it } from "vitest";
import { endpointFailure } from "../src/editor/fetchError.ts";

describe("endpointFailure", () => {
  it("tells a write route's editor that nothing was written", () => {
    expect(endpointFailure(new Error("Failed to fetch"), "Tier")).toBe(
      "Failed to fetch — is the dev server still running? Nothing was written.",
    );
    expect(endpointFailure("offline", "demotion")).toBe(
      "The demotion endpoint could not be reached. Nothing was written.",
    );
  });

  it("makes no claim about writing for a read route", () => {
    expect(endpointFailure(new Error("Failed to fetch"), "evidence", null)).toBe(
      "Failed to fetch — is the dev server still running?",
    );
    expect(endpointFailure("offline", "day", null)).toBe("The day endpoint could not be reached.");
  });

  it("carries a route's own aftermath", () => {
    expect(endpointFailure("offline", "add", "Sending it again is safe.")).toBe(
      "The add endpoint could not be reached. Sending it again is safe.",
    );
  });
});
