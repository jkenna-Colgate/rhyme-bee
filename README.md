# Rhyming Bee

A daily word puzzle in the spirit of NYT Spelling Bee, with one substitution:
the mechanic is **sound**, not spelling. You are given one Seed Word, spoken
aloud as well as shown, and you hunt for as many words as you can that rhyme
with it.

![A Daily Puzzle in play. The Seed Word is ghost, respelled GOH-st. Six of its 31 Answers are found, among them coast, diagnosed and engrossed, for a Score of 40 and the Rank of Silver Tongue.](./docs/images/daily-puzzle.png)

**[Play today's Puzzle](https://bramble-bee.kenna-dev.workers.dev)**. It is a
friends-and-family playtest rather than a finished product, so expect rough
edges and the occasional word it gets wrong.

Building it turned out to be mostly not a programming problem. Deciding what
counts as a rhyme is easy until you try to write it down, at which point you
have to rule on whether `chocolate` rhymes with `ate` (it does not), whether
`stalk` rhymes with `stock` (in this game, yes), and which single accent the
game adjudicates in, given that rhyme is a property of a word pair in an accent
and no two speakers quite share one. Every one of those rulings is written down,
including the ones that were made, shipped, and then reversed.

## Start here

- **[GLOSSARY.md](./GLOSSARY.md)**: the glossary. Seed Word, Rhyme Key, Answer,
  Bonus Word, Session, Rank. Each entry carries an _Avoid_ list, which is the
  half that does the work.
- **[docs/adr/](./docs/adr/)**: the decisions, and why the obvious alternatives
  were rejected. [ADR-0001](./docs/adr/0001-rhyme-is-the-last-stressed-syllable.md)
  (what a rhyme is) and
  [ADR-0003](./docs/adr/0003-word-prevalence-not-corpus-frequency.md) (which
  words a player can be expected to come up with) were both reversed mid-design
  and record it, so they are the two worth reading first.

## The rules, in short

Two words rhyme when the sounds from their **last stressed vowel** onward match,
primary stress or secondary. That sequence of sounds is a word's Rhyme Key, and
two words rhyme when they share one. So `impregnate` rhymes with `ate` on its
secondary stress, and `chocolate` does not, because its final vowel is an
unstressed schwa rather than the /eɪ/ of `ate`. Spelling is irrelevant, so
`eight` counts.

The game adjudicates in General American, and says the Seed Word out loud as you
start, because a rhyme is only a rhyme in an accent. Committing to one accent
means some verdicts are wrong under yours. That is a stated cost rather than an
oversight ([ADR-0002](./docs/adr/0002-general-american-is-the-only-accent.md)).

Every rhyming word that is a word at all holds one of two Tiers. An **Answer**
scores and counts toward your Rank. A **Bonus Word** is a real word a player
hunting rhymes would not come up with (`servility` for `facility`, or
`objurgate`), and is celebrated as a find without counting. Names are neither:
`Kate` obviously rhymes with `ate`, and is refused with a reason of its own,
because the space of names has no defensible edge.

Rank runs from Beginner to Laureate as a percentage of the Puzzle's maximum
Score, so it means the same thing on a day with thirty Answers and a day with a
hundred.

## What the game records

The deployed game sends a copy of each Daily Puzzle you play to the game's
private storage, so the maintainer can see how hard each day really was and
which words it wrongly refuses
([ADR-0019](./docs/adr/0019-session-records-are-whole-and-unlinked.md)). It is
sent once the game has loaded and when you leave the page, and again if you play
on. Each copy holds:

- the date and the day's Seed Word (with the Rhyme Key it is played on),
- every word you entered, in the order you entered it, including the ones the
  game refused,
- whether you took the Reveal,
- a random id for that one Session, so a later copy replaces an earlier one,
- for today's Daily Puzzle only, which version of the rhyme list judged it.

It does **not** hold your name, an account, any identifier for you or your
browser, your IP address (it is used to limit how often a browser can send,
then dropped), or the time of any word. The id is new every day, so nothing
links one day's copy to another's. Free Play and the Tutorial are never sent,
and a development build sends nothing. Your browser keeps the same Sessions it
always has; nothing about play changes if sending fails.

Copies are read on the maintainer's machine and by a monthly job on GitHub, and
never committed to this repository. Single words from them can be, with nothing
to say who entered them: a Bonus Word enough players find becomes an Answer, and
a refused word may go to the Judge, a language model. A word you report with
"should count" is sent separately, as an Appeal, and goes to the Judge too.

## How this was built

Most of the code here was written by coding agents, and the repository is shaped
around that. The glossary and the ADRs are durable context, so that an agent
need not be told the same things again: the glossary is loaded into every
session, and an ADR is opened when a task turns on it. Issues are the unit of
work, specified to the point where an agent can pick one up cold and finish it,
and several run in parallel in their own git worktrees. Commit messages and ADRs
cite issue numbers heavily, because that trail is how the next cold session
finds its way back to the reasoning.

The honest claim is not that agents made this fast. It is that the design
discipline is what made the agent work tractable at all. An agent with no memory
between sessions will cheerfully reinvent a decision you already made and
rejected, propose the alternative an ADR spends four paragraphs declining, and
quietly rename Free Play to "practice mode" on the way past. Writing the
glossary and the ADRs would have been worth doing for a solo project anyway.
They only became load-bearing once something else was doing the typing, and the
_Avoid_ lists exist because vocabulary drift is the first symptom you notice.

## Where things are

To read the code, follow one word through it:

1. [`web/src/PuzzleView.tsx`](./web/src/PuzzleView.tsx) is where it is typed.
2. [`src/session.ts`](./src/session.ts), the Session, takes it as a Submission.
3. [`src/rhymeIndex.ts`](./src/rhymeIndex.ts) rules on it, in `adjudicate`.
4. [`src/normalise.ts`](./src/normalise.ts) explains the ruling: Normalisation
   settled how the word is read when the index was built
   ([ADR-0010](./docs/adr/0010-normalisation-erases-inaudible-contrasts.md)).

The folders, and the guides:

- **[`src/`](./src/)**: the game's rules. Only its tests import from the other
  two.
- **[`scripts/`](./scripts/)**: the commands, one folder to a job. It never
  imports from `web/`.
- **[`web/`](./web/)**: the front end, the Worker and the Editor's Pass, with its
  own package. From `scripts/` it imports only `shared/` and `editor/`.
- **[docs/data.md](./docs/data.md)**: the build pipeline, its pinned data
  inputs, and their licences.
- **[docs/deploy.md](./docs/deploy.md)**: how the game reaches players, the
  daily refine loop, and rolling a bad deploy back.
- **[docs/editors-pass.md](./docs/editors-pass.md)**: the read a puzzles editor
  does on a Daily Puzzle before its date arrives.

## Building and testing

```
npm install
npm install --prefix web
npm test              # the whole suite, web/ included
npm run typecheck     # src/ and scripts/ (for web/: npm run --prefix web typecheck)
npm run build:index   # build the index from data/
npm run histogram     # answer ADR-0004: how many playable Rhyme Keys exist
npm run play          # play a Puzzle in the terminal
npm run deploy        # build the index and the shell, and ship both (docs/deploy.md)
```

The index is built from four large sources that are not in this repository
([docs/data.md](./docs/data.md)). Without them it cannot be built or played, and
some tests cannot run.

`play` and `histogram` work within a playable size band, set by the `BAND_MIN` /
`BAND_MAX` env vars (default `20` / `120`). `play` takes `--day 1..7` (1 easiest
to 7 hardest) or `--seed <word>`.

Windows PowerShell mangles flags in ways that fail silently. See
[docs/powershell.md](./docs/powershell.md) before you spend an afternoon on it.

## Licence and data

MIT, see [LICENSE](./LICENSE). That covers the code and the game's own data
files committed alongside it: the Schedule, the pronunciation supplement, and
the other corrections and rulings in `data/`.

It does not cover the upstream data the build reads, which is pinned rather than
committed and carries its own terms. [docs/data.md](./docs/data.md) records the provenance and licence
of each source; [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md) vendors the
notices that have to travel with redistributed material, CMUdict's above all.

One source, the word prevalence norms behind the Answer and Bonus Word split, is
still recorded as licence unconfirmed. That is tracked and not papered over.
