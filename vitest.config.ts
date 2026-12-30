import { configDefaults, defineConfig } from "vitest/config";

/**
 * The suite is the `__tests__/` folders under `src/`, `scripts/` and `web/` —
 * one Vitest run at the repo root covers all three, because `web/`
 * imports the engine's TypeScript source directly and needs no build step.
 *
 * The one exclusion is there because implementation agents work in git worktrees
 * under `.claude/worktrees/`, each a full checkout with its own copy
 * of every test file, and Vitest's default glob happily walks into them: with
 * seven worktrees present a bare `npm test` reported 242 files and 3625 tests
 * against a real suite of 44 and 706. It passed, which is the dangerous part —
 * the number is wrong in the reassuring direction, and it counts a stale agent
 * branch's tests as evidence about this one.
 */
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "**/.claude/**"],
    // Away from UTC, where the local date and the UTC date differ for part of every day.
    env: { TZ: "America/Los_Angeles" },
    expect: { requireAssertions: true },
  },
});
