import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LoadError } from "../LoadError.tsx";

const MESSAGE = "Could not fetch the index (404 Not Found).";

function shown(dev: boolean): string {
  vi.stubEnv("DEV", dev);
  return renderToStaticMarkup(<LoadError message={MESSAGE} />).replace(/<[^>]*>/g, " ");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a load that failed", () => {
  it("tells a player what happened and what to do next", () => {
    const text = shown(false);
    expect(text).toContain("Couldn’t load the puzzle.");
    expect(text).toContain(
      "Check your connection and reload the page. If that doesn’t work, try again later.",
    );
  });

  it("names no command and no error to a player", () => {
    const text = shown(false);
    expect(text).not.toMatch(/npm|index/i);
    expect(text).not.toContain(MESSAGE);
  });

  it("gives the error and the build command under npm run dev", () => {
    const text = shown(true);
    expect(text).toContain(MESSAGE);
    expect(text).toContain("npm run build:index");
  });
});
