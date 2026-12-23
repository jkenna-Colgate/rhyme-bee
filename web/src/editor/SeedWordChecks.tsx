/**
 * The Seed Word test on each scheduled day whose Seed Word was just given a
 * reading, by an add or by a correction. It names the Seed Word run rather than
 * running it: that repair path is the only one that changes the Schedule, and it
 * moves only a day that fails the test.
 */

import type { ScheduledSeedWordCheck } from "../../../src/seedWord.ts";

export function SeedWordChecks({ checks }: { checks: ScheduledSeedWordCheck[] | null }) {
  if (checks === null) {
    return (
      <p className="editor-write-failed">
        A reading was written to a scheduled Seed Word, but the Seed Word test could not run on the
        rebuilt index. Run <code>npm run build:index</code>, then <code>npm run seeds:test</code>.
      </p>
    );
  }
  if (checks.length === 0) return null;
  return (
    <ul className="editor-seed-word-checks">
      {checks.map((check) => (
        <li key={check.date} className={check.passes ? "editor-reach" : "editor-write-failed"}>
          <strong>{check.date}</strong>, Seed Word <strong>{check.seed}</strong>: {check.line}{" "}
          {!check.passes && (
            <>
              {check.next === null
                ? "No word of its family passes, so the day would be Free Play."
                : `The day would keep ${check.rhymeKey} and go to ${check.next}.`}{" "}
              Run <code>npm run seeds:test -- --write</code> to write it; it repairs the days that
              fail the test and moves no other.
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
