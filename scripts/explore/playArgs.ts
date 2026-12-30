/**
 * Pure parser for the `npm run play` flags: `--day 6` or `--day=6`, `--seed books`
 * or `--seed=books`. A bare number is accepted as the day, which is why a
 * PowerShell-mangled `npm run play -- --day 6` can look as if it worked
 * (`docs/powershell.md`). Throws on invalid input.
 */

export const DAYS = 7;

export interface PlayArgs {
  seed?: string;
  day?: number;
}

export function parsePlayArgs(argv: string[]): PlayArgs {
  const args: PlayArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    const eq = token.indexOf("=");
    // Equals form carries the value in the same token; the space form takes the
    // next one. `inline` distinguishes them so an empty `--seed=` still errors.
    const flag = eq === -1 ? token : token.slice(0, eq);
    const inline = eq === -1 ? undefined : token.slice(eq + 1);

    if (flag === "--seed") {
      const value = inline ?? argv[++i];
      if (value === undefined || value === "") {
        throw new Error("--seed needs a word, e.g. --seed=book");
      }
      args.seed = value;
    } else if (flag === "--day") {
      const value = Number(inline ?? argv[++i]);
      if (!Number.isInteger(value) || value < 1 || value > DAYS) {
        throw new Error(`--day needs an integer 1..${DAYS} (1 easiest, ${DAYS} hardest)`);
      }
      args.day = value;
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }
  return args;
}
