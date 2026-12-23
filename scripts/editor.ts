/**
 * The Editor's Pass commands: read a Daily Puzzle the night before, and add the
 * words that read turns up as missing.
 *
 *   npm run editor:read                                     # tomorrow
 *   npx tsx scripts/editor.ts read --date 2026-08-20        # a named day
 *   npx tsx scripts/editor.ts read --seed thunder           # audition an unscheduled Seed
 *   npx tsx scripts/editor.ts add --words "placeholder,toothache"
 *   npx tsx scripts/editor.ts add --words earache --rhymeKey "EY K"
 *
 * On PowerShell, invoke tsx as above or quote the separator
 * (`npm run editor:read '--' '--date=2026-08-20'`): a bare `--` is eaten and the
 * flags vanish or leak through as words (`docs/powershell.md`).
 */

import { localCalendarDate } from "../src/schedule.ts";
import type { AddTarget } from "../web/src/editor/addOutcome.ts";
import { add, printAddOutcome, targetFor } from "./editorAdd.ts";
import { parseEditorArgs, tomorrow, type EditorArgs } from "./editorArgs.ts";
import { audition, readDay } from "./editorRead.ts";
import { fail, loadSchedule, message } from "./editorShell.ts";

let args: EditorArgs;
try {
  args = parseEditorArgs(process.argv.slice(2));
} catch (error) {
  fail(message(error));
}

const schedule = loadSchedule();

if (args.command === "add") {
  const aim: AddTarget =
    args.rhymeKey !== undefined
      ? { target: args.rhymeKey, provenance: "an explicit Rhyme Key" }
      : targetFor(schedule, args.date ?? tomorrow(localCalendarDate()));
  printAddOutcome(await add(args.words!, aim));
} else if (args.seed !== undefined) {
  audition(schedule, args.seed);
} else {
  readDay(schedule, args.date ?? tomorrow(localCalendarDate()));
}
