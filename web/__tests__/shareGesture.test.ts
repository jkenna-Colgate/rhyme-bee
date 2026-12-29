import { describe, expect, it, vi } from "vitest";
import { DEFAULT_RANK_LADDER, type LadderRank } from "../../src/scoring.ts";
import { shareRank, type ShareContext } from "../src/share/shareGesture.ts";
import { shareTargetFor, shareTargets } from "../src/share/shareTargets.ts";

const ORIGIN = "https://example.test";
const LAUREATE = { label: "Laureate" };

function urlFor(label: string, ladder: LadderRank[] = DEFAULT_RANK_LADDER): string {
  const target = shareTargetFor(ladder, ORIGIN, label);
  if (target === undefined) throw new Error(`no share target for ${label}`);
  return target.url;
}

function shareContext(overrides: Partial<ShareContext> = {}): ShareContext {
  return {
    origin: ORIGIN,
    ladder: DEFAULT_RANK_LADDER,
    share: vi.fn(async () => {}),
    copy: vi.fn(async () => {}),
    ...overrides,
  };
}

function abortError(): Error {
  const error = new Error("Share canceled");
  error.name = "AbortError";
  return error;
}

describe("shareRank", () => {
  describe("where a native share sheet exists", () => {
    it("uses it, and reports that it shared", async () => {
      const deps = shareContext();

      await expect(shareRank(LAUREATE, deps)).resolves.toBe("shared");
      expect(deps.share).toHaveBeenCalledTimes(1);
    });

    it("hands the composer the bare URL alone", async () => {
      const share = vi.fn(async () => {});

      await shareRank(LAUREATE, shareContext({ share }));

      expect(share).toHaveBeenCalledWith({ url: urlFor("Laureate") });
    });

    it("leaves the clipboard alone", async () => {
      const copy = vi.fn(async () => {});

      await shareRank(LAUREATE, shareContext({ copy }));

      expect(copy).not.toHaveBeenCalled();
    });

    it("reports a cancelled sheet as neither shared nor copied", async () => {
      const copy = vi.fn(async () => {});
      const share = vi.fn(async () => {
        throw abortError();
      });

      await expect(shareRank(LAUREATE, shareContext({ share, copy }))).resolves.toBe("dismissed");
      expect(copy).not.toHaveBeenCalled();
    });

    it("falls back to the clipboard when the sheet fails for any other reason", async () => {
      const copy = vi.fn(async () => {});
      const share = vi.fn(async () => {
        throw new Error("NotAllowedError");
      });

      await expect(shareRank(LAUREATE, shareContext({ share, copy }))).resolves.toBe("copied");
      expect(copy).toHaveBeenCalledWith(urlFor("Laureate"));
    });
  });

  describe("where none exists", () => {
    it("copies the URL instead, and reports that it copied", async () => {
      const copy = vi.fn(async () => {});

      await expect(shareRank(LAUREATE, shareContext({ share: undefined, copy }))).resolves.toBe(
        "copied",
      );
      expect(copy).toHaveBeenCalledWith(urlFor("Laureate"));
    });

    it("reports a refused clipboard rather than claiming a copy", async () => {
      const copy = vi.fn(async () => {
        throw new Error("NotAllowedError: write permission denied");
      });

      await expect(shareRank(LAUREATE, shareContext({ share: undefined, copy }))).resolves.toBe(
        "failed",
      );
    });

    it("reports failure rather than throwing when the browser can do neither", async () => {
      const deps = shareContext({ share: undefined, copy: undefined });

      await expect(shareRank(LAUREATE, deps)).resolves.toBe("failed");
    });
  });

  it("shares the URL the build wrote, for every Rank on the ladder", async () => {
    for (const target of shareTargets(DEFAULT_RANK_LADDER, ORIGIN)) {
      const share = vi.fn(async () => {});

      await expect(shareRank({ label: target.label }, shareContext({ share }))).resolves.toBe(
        "shared",
      );
      expect(share).toHaveBeenCalledWith({ url: target.url });
    }
  });

  it("shares against the ladder it is given rather than the shipped one", async () => {
    const ladder: LadderRank[] = [
      { threshold: 0, label: "Novice" },
      { threshold: 60, label: "Trouvère" },
    ];
    const share = vi.fn(async () => {});

    await shareRank({ label: "Trouvère" }, shareContext({ ladder, share }));

    expect(share).toHaveBeenCalledWith({ url: urlFor("Trouvère", ladder) });
  });

  it("does nothing at all for a Rank the ladder does not hold", async () => {
    const deps = shareContext();

    await expect(shareRank({ label: "Poet Laureate of Mars" }, deps)).resolves.toBe("failed");
    expect(deps.share).not.toHaveBeenCalled();
    expect(deps.copy).not.toHaveBeenCalled();
  });
});
