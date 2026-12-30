# Rhyming Bee

A daily word puzzle like NYT Spelling Bee, but about **sound** instead of
spelling. The game gives you one Seed Word, spoken aloud as well as shown, and
you find as many words as you can that rhyme with it.

![A Daily Puzzle in play. The Seed Word is ghost, respelled GOH-st. Six of its 31 Answers are found, among them coast, diagnosed and engrossed, for a Score of 40 and the Rank of Silver Tongue.](./docs/images/daily-puzzle.png)

**[Play today's Puzzle](https://bramble-bee.kenna-dev.workers.dev)**. It is a
playtest for friends and family, so expect rough edges and the occasional word
it gets wrong.

Most of the work was deciding what counts as a rhyme. Does `chocolate` rhyme
with `ate`? It does not. Does `stalk` rhyme with `stock`? In this game, yes. Two
words can rhyme in one accent and not in another, so the game also had to pick a
single accent to judge in. Every one of those rulings is written down, including
the ones that shipped and were later reversed.

## Start here

- **[GLOSSARY.md](./GLOSSARY.md)** defines the project's terms, such as Seed
  Word, Rhyme Key, Answer and Rank. Most entries have an _Avoid_ list of the
  words not to use instead.
- **[docs/adr/](./docs/adr/)** holds the decisions, and why the obvious
  alternatives were rejected. Read these two first, because both were reversed
  mid-design and say why:
  - [ADR-0001](./docs/adr/0001-rhyme-is-the-last-stressed-syllable.md) decides
    what a rhyme is.
  - [ADR-0003](./docs/adr/0003-word-prevalence-not-corpus-frequency.md) decides
    which words a player can be expected to come up with.

## The rules, in short

A word's Rhyme Key is its sounds from the **last stressed vowel** onward. The
stress may be primary or secondary. Two words rhyme when they share a Rhyme Key.
So `impregnate` rhymes with `ate` on its secondary stress. `chocolate` does not,
because its final vowel is an unstressed schwa and the vowel of `ate` is /eɪ/.
Spelling is irrelevant, so `eight` counts.

The game judges in General American, and says the Seed Word out loud as you
start so that you hear the accent. If you speak with another accent, some
verdicts will be wrong for you. The project accepts that cost
([ADR-0002](./docs/adr/0002-general-american-is-the-only-accent.md)).

Every rhyming word that is a word at all holds one of two Tiers. An **Answer**
scores and counts toward your Rank. A **Bonus Word** is a real word that a player
hunting rhymes would not come up with, such as `servility` for `facility`, or
`objurgate`. The game accepts and celebrates it, but it scores nothing. Names are
neither. `Kate` rhymes with `ate`, but the game refuses it and tells you it is a
name, because the supply of names is endless.

Rank runs from Beginner to Laureate as a percentage of the Puzzle's maximum
Score, so it means the same thing on a day with thirty Answers and a day with a
hundred.

## What the game records

The deployed game sends a copy of each Daily Puzzle you play to the game's
private storage. The maintainer uses the copies to see how hard each day really
was and which words the game wrongly refuses
([ADR-0019](./docs/adr/0019-session-records-are-whole-and-unlinked.md)). The game
sends a copy once it has loaded and when you leave the page, and again if you
play on. Each copy holds:

- the date, the day's Seed Word and the Rhyme Key it is played on
- every word you entered, in the order you entered it, including the ones the
  game refused
- whether you took the Reveal
- a random id for that one Session, so a later copy replaces an earlier one
- for today's Daily Puzzle only, which version of the rhyme list judged it

It does **not** hold your name, an account, any identifier for you or your
browser, your IP address, or the time of any word. The server uses your IP
address to limit how often a browser can send, then drops it. The id is new
every day, so nothing links one day's copy to another's. Free Play and the
Tutorial are never sent, and a development build sends nothing. Your browser
keeps the same Sessions it always has, and play does not change if sending fails.

The copies are read on the maintainer's machine and by a monthly job on GitHub.
They are never committed to this repository. Single words from them can be, with
nothing to say who entered them. A Bonus Word that enough players find becomes an
Answer, and a refused word may go to the Judge, which is a language model. A word
you report with "should count" is sent separately, as an Appeal, and goes to the
Judge too.

## How this was built

Coding agents wrote most of the code here, and the repository is organised for
them. An agent remembers nothing between sessions, so the glossary is loaded into
every session, and an agent opens an ADR when its task depends on that decision.
Each issue is specified so that an agent with no other context can finish it.
Several agents work in parallel, each in its own git worktree. Commit messages
and ADRs cite issue numbers, so that a later session can find the reasoning.

This is not a claim that agents made the work fast. The agents could do it at all
because the design was written down. Without that, an agent will reinvent a
decision that was already made and rejected, propose the alternative an ADR
spends four paragraphs declining, and rename Free Play to "practice mode" while
it is there. The glossary and the ADRs would have been worth writing for a solo
project. With agents writing the code they became necessary. The _Avoid_ lists
exist because wrong names are the first problem you notice.

## Where things are

To read the code, follow one word through it:

1. The player types it in [`web/src/PuzzleView.tsx`](./web/src/PuzzleView.tsx).
2. The Session, [`src/session.ts`](./src/session.ts), takes it as a Submission.
3. `adjudicate`, in [`src/rhymeIndex.ts`](./src/rhymeIndex.ts), rules on it.
4. [`src/normalise.ts`](./src/normalise.ts) explains the ruling. It holds
   Normalisation, which settled how the word is read when the index was built
   ([ADR-0010](./docs/adr/0010-normalisation-erases-inaudible-contrasts.md)).

The folders and the guides:

- **[`src/`](./src/)** holds the game's rules. Only its tests import from the
  other two folders.
- **[`scripts/`](./scripts/)** holds the commands, one folder to a job. It never
  imports from `web/`.
- **[`web/`](./web/)** holds the front end, the Worker and the Editor's Pass, and
  has its own package. From `scripts/` it imports only `shared/` and `editor/`.
- **[docs/data.md](./docs/data.md)** covers the build pipeline, its pinned data
  inputs, and their licences.
- **[docs/deploy.md](./docs/deploy.md)** covers how the game reaches players, the
  daily refine loop, and rolling back a bad deploy.
- **[docs/editors-pass.md](./docs/editors-pass.md)** covers how a puzzles editor
  reads and corrects a Daily Puzzle before its date arrives.

## Building and testing

```
npm install
npm install --prefix web
npm test              # the whole suite, web/ included
npm run typecheck     # src/ and scripts/ (for web/: npm run --prefix web typecheck)
npm run build:index   # build the index from data/
npm run histogram     # count the playable Rhyme Keys (ADR-0004)
npm run play          # play a Puzzle in the terminal
npm run deploy        # build the index and the shell, and ship both (docs/deploy.md)
```

The index is built from four large sources that are not in this repository
([docs/data.md](./docs/data.md)). Without them you cannot build the index or play
the game, and some tests cannot run.

`play` and `histogram` work within a playable size band, set by the `BAND_MIN`
and `BAND_MAX` environment variables (default `20` and `120`). `play` takes
`--day 1..7`, where 1 is easiest and 7 is hardest, or `--seed <word>`.

Windows PowerShell can drop or change these flags without an error. If you use
it, read [docs/powershell.md](./docs/powershell.md) first.

## Licence and data

The code is under the MIT licence, in [LICENSE](./LICENSE). The licence also
covers the game's own data files committed alongside it: the Schedule, the
pronunciation supplement, and the other corrections and rulings in `data/`.

It does not cover the upstream data the build reads, which is pinned, is not
committed, and has its own terms. [docs/data.md](./docs/data.md) records where
each source came from and its licence.
[THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md) holds the notices that must
travel with redistributed material, including CMUdict's.

The licence of one source is still unconfirmed: the word prevalence norms behind
the Answer and Bonus Word split. That question is deferred for as long as the
game earns no money
([#5](https://github.com/jkenna-Colgate/rhyme-bee/issues/5)).
