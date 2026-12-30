# Tier overrides record retrieval, which prevalence cannot measure

**Status:** amended 2026-10-25, 2026-11-19 and 2026-12-30. The editor is no longer the only writer of Tier verdicts. With nobody ruling on it, the unattended loop moves a Bonus Word to Answer once Session Records show that enough players produce it, from a file of its own read over this one, and a verdict the editor locks beats it. Nothing but the editor moves a word to Bonus Word. The threshold did move, to an Answer line of 1.00, on blind marks of Retrieval rather than on the collateral argued below (ADR-0003, amended 2026-11-10); the override is still the only lever for a ranking inversion, and the `answer-rare` sentinel is now 1.1. A row records the ruling and no prevalence figure.

A committed layer, `data/tier-overrides.csv`, lets the puzzles editor set any word's **Tier** by name, overriding the measured prevalence the split is otherwise drawn from ([ADR-0003](./0003-word-prevalence-not-corpus-frequency.md)). It is merged over the parsed prevalence map at index-build time, before `RhymeIndex#tier` reads it, so no adjudication code learns that overrides exist. Like the pronunciation supplement it is **permanent infrastructure, not a patch** ([ADR-0009](./0009-pronunciation-supplement-is-the-permanent-override-layer.md)): any prevalence source will get some words wrong for this game's purposes, because the game needs a quantity no such source measures.

This is the mechanism ADR-0003 already called for — *"prevalence sorts the tiers automatically, but a light human pass over each curated puzzle catches the handful the data gets wrong"* — built at last, and narrowed. ADR-0003 gave that human pass two jobs: catching individual errors, and tuning the threshold. This ADR keeps the first and severs the second (see **The circularity this must never become**).

## Why prevalence cannot decide this

Word prevalence measures **recognition**: the proportion of surveyed people who report knowing a string when shown it. The game needs **retrieval**: whether a player, given a Seed Word, will *produce* the word from nothing. For most vocabulary the two track each other closely enough that the difference never surfaces. For one class they come apart maximally — **transparent prefix compounds**, where a reader confronted with `counter·thrust` can obviously decode it and will tick the box, and a player hunting rhymes for `bust` will never think of it.

The class is large. **324 of the 1,545 prefix-derived Answers on the shipped schedule score below 1.0** — `unsex` (0.009), `postganglionic` (0.018), `readmit` (0.030), `antigun` (0.045), `ungird` (0.054), `interleave` (0.078), `resit` (0.095), `midmost` (0.096), `outtalk` (0.125). It is also machine-visible: every prefix involved is already in `PREFIXES` (`src/affixes.ts:112`), and `Derivation.isDerived` already detects the class, so a future worklist can sort by it.

Crucially, the failure is a **ranking inversion, not a miscalibrated line**. On the Seed Word `bust`:

| word | prevalence | Pknown |
|---|---|---|
| `misadjust` | **0.8149** | 79.5% |
| `readjust` | **0.7638** | 78.0% |

The data ranks `misadjust` *above* `readjust`, and no threshold anywhere on the scale reorders two words. A player will produce `readjust` readily and `misadjust` essentially never. A per-word lever is the only instrument that can express this, because the defect is in the ordering rather than in where the ordering is cut.

None of this is a defect in Brysbaert et al. It is a proxy failing at its edge, used for a purpose it was not collected for.

## Why not move the threshold instead

The threshold (`KNOWNNESS_THRESHOLD`, today `0.0`) is the obvious lever and is the **higher-variance instrument, not the safer one**. It is also not arbitrary: `0.0` means "an Answer is a word about half of surveyed people know". Measured against the 10,578 unique Answers the shipped schedule serves:

| threshold | ≈ Pknown | Answers demoted |
|---|---|---|
| 0.0 (today) | 50% | — |
| 0.25 | 60% | 241 |
| 0.5 | 69% | 575 |
| 1.0 | 84% | 1,634 |
| 1.25 | 90% | 2,339 |

The collateral at 1.0 is the whole point: `assuage` (0.983), `tryst` (0.983), `bombast` (0.983), `frenetic` (0.981), `banality` (0.980), `engender` (0.980), `linchpin` (0.991), `tome` (0.989), `centenarian` (0.994), `orthography` (0.987) — every one demoted. That is precisely the `defenestrate` class ADR-0003 chose prevalence *for* and [ADR-0006](./0006-scoring-is-length-dominant-with-a-flat-rare-bonus.md) built the rare bonus *around*. They cluster in a dense band just under 1.0, which is why a threshold move there is destructive out of proportion to its size.

**The threshold stays at 0.0, or nudges no further than 0.5. It is set as a policy sentence against the Pknown column above, and nothing else.**

## Why the layer carries numbers rather than verdicts

The layer could have stored a Tier verdict directly, with a separate field for rarity. It stores a **prevalence value** instead, and each verdict compiles to one of three constants.

The alternative was seriously considered and is the more theoretically honest design, because a hand-set number in a field documented as measured prevalence is a fabrication. It was rejected on three grounds. The field was never truth to begin with — it is an approximation of recall, which is the whole argument above. The layer is separable, so the provenance of any doctored value is the file itself, and a rebuild without it is always possible. And keeping one type means `#tier`, `isRare`, `scoreEntry` and `measureAnswers` are all untouched: the override cannot introduce a second tiering path that drifts from the first.

The cost of that choice is that a verdict's meaning depends on where two knobs sit. It is paid with a **build-time guard**: `npm run build:index` asserts that each sentinel still yields its intended Tier and rarity under the current `ScoringConfig`, and fails if a knob has moved underneath it. The risk is not eliminated, it is made loud.

## The circularity this must never become

The verdicts in this file are **rulings, not a training set**.

It is tempting, and wrong, to plot the prevalence of demoted words and slide the threshold to fit. Tuning a threshold to agree with one's own labels returns one's own opinion wearing a number, and would destroy the independent standing that makes the threshold worth having. The threshold is chosen against the Pknown table above, which requires no labels at all. **Overrides never calibrate the threshold.**

## Consequences

- **The file is `data/tier-overrides.csv`**, columns `word,verdict,decided,note`. It is machine-written by the Editor's Pass and never hand-edited.

- **Four verdicts**, compiling to prevalence values:

  | verdict | value | effect |
  |---|---|---|
  | `bonus` | -3.0 | below the observed minimum (-2.11); a Bonus Word |
  | `answer-rare` | 0.6 | an Answer, and rare (73% known) — earns `rareBonus` and counts toward Difficulty |
  | `answer-common` | +3.0 | above the observed maximum (+2.58); an ordinary Answer |
  | `none` | — | no patch applied; prevalence governs |

  `none` exists because withdrawal and reversal are different acts. "Undoing" a demotion with `answer-common` would pin the word to +3.0, silently stripping the rare bonus from a word that measured below 0.7 — the editor would believe they had reverted and would be wrong.

- **The sentinel values are not free parameters.** `bonus` and `answer-common` sit outside the observed data range deliberately. `0.6` is boxed between the Answer threshold below and `rareKnownnessCutoff` (0.7) above, so it has no wide margin; it clears a threshold nudge to 0.5 and is covered by the build guard on the other side.

- **The file is append-only, last-wins.** A word may appear many times; the build takes the last row. Appending cannot corrupt what is already written, whereas rewriting a row opens a crash window over a file that can never be regenerated. History is preserved and the reversal record is itself evidence. The readout flags any word carrying more than one row, so a reversal is never invisible.

- **`data/demotions.txt` is untouched and stays separate.** It removes **wordhood** — a demoted word is *rejected*, with a named reason the player sees ([ADR-0011](./0011-reading-manufacture-is-frozen.md) fixes it as the first build stage, so every later stage reads a corrected word list). No prevalence value can express that: setting `kate` to -3.0 leaves its wordhood intact and returns it as an accepted, celebrated Bonus Word. The two files also have opposite growth policies — `demotions.txt` is bounded by design and argues for its own bounds in its header; this one grows with every Editor's Pass.

- **An override is global across a word's Rhyme Keys**, because knownness is a property of a word rather than of a family. This falls out of patching prevalence and is the intended reading: a word a player cannot retrieve cannot be retrieved on either of its keys.

- **Schedule figures will move, and band membership stays advisory.** Re-tiering changes a day's answer count, maximum Score and Difficulty. `checkDayDrift` decides `drifted` purely by band membership (`src/schedule.ts:443`), and the recorded figures are displayed rather than compared, so there is nothing to "re-record" to silence it. The editor warns and never blocks: [ADR-0012](./0012-the-schedule-is-a-reviewed-artifact.md) binds the calendar, not what a Puzzle contains, and a tool that refused the editor's judgement would invert this ADR. The remedy for a day genuinely spoiled is to re-deal that one day's Seed.

- **Blast radius is one day.** The shipped schedule uses 260 distinct Rhyme Keys across 260 days with no repeats, so an override touches at most one scheduled day per Rhyme Key of the word. Rechecking the affected days costs ~90 ms each; rechecking all 260 costs 23 s and stays a deliberate pre-ship action.

- **Authoring is the Editor's Pass**, and this layer is what moves it to a browser: a Tier judgement is picking from a displayed list, which is the task a CLI is worst at, and this ADR makes that act routine. See [ADR-0016](./0016-the-editors-pass-is-a-browser-tool.md).

## Amendment, 2026-10-25: Session Records move a word to Answer

Settled in
[Do a Tier move from Session Records and a No False Accepts correction land with nobody ruling on them?](https://github.com/jkenna-Colgate/rhyme-bee/issues/242).

This ADR says nothing measures retrieval. Session Records do, for the words a
Puzzle already holds: a word a player found is a word that player produced.
They read in one direction only, and the unattended loop acts in that direction
alone.

**A Bonus Word moves to Answer when enough players produce it.** The job with
no model in it ([ADR-0021](./0021-the-unattended-loop-calls-a-model-in-one-place.md))
moves a word once there is 95% confidence that more than a set share of players
find it. The share is a setting with no value claimed. The evidence is per word,
pooled over every Session on every day the word is in and over every lap, and a
find counts whether the word was an Answer or a Bonus Word when it was found.
The move is a Tier verdict on the word, so it holds on every Rhyme Key the word
rhymes on, as an override always has. It does not wait for a day to fail the
Reachability floor and is not that floor's fix: a day under the floor is listed
in the job's run report, and its levers (the Laureate line among them) are the
maintainer's.

**Nothing in the loop moves a word to Bonus Word.** A Session that never found a
word may have stopped early, for a reason that has nothing to do with the word,
and the record cannot tell the two apart. Moving such words would also feed
itself: a smaller maximum Score brings Laureate sooner, players stop sooner,
and the words they no longer reach look unknown in turn. A word leaves the
Answers only by the editor's verdict, as before.

**The job writes a file of its own, read over this one.** Prevalence, then the
editor's verdicts, then the job's moves. The editor's verdicts are judgment and
the job's are evidence, so the evidence wins. The editor can still overrule it
by **locking** a verdict, which the job never overrides. With moves in one
direction, a lock has one use: keeping a Bonus Word from becoming an Answer.
The job never writes this file, so its header stays true.

**Only a word with a prevalence row, and not in the names data, can move.**
Players also type words to see what scores, so a high find share is evidence
that a word is produced and not that it is a word. 2,596 of the 3,238 Bonus
Words on the Schedule have no prevalence row, which is mostly why they are
Bonus Words: a sample is names (`blayne`, `rudolf`), junk (`goen`, `woom`),
misspellings (`opthalmology`) and a few real words (`unamended`). The real ones
can still be moved by the editor. A word held back is listed in the run report,
as is every move and every editor verdict a move overrode.

The remaining risk is a known word on a wrong reading that many players type
anyway. Nothing checks it, and a lock or a Demotion undoes it on a later visit.

Built in [#270](https://github.com/jkenna-Colgate/rhyme-bee/issues/270): the
job is `npm run tier:moves`, its file is `data/tier-moves.csv`, and the lock is
an optional last column, `locked`, on a row of this file. The bound is the
exact (Clopper-Pearson) one, named in `src/tierMoves.ts`, which holds the
unclaimed settings.

### Rejected

**An Answer nobody found becomes a Bonus Word, on a day under the floor.** This
was the Reachability floor's fix in
[What number passes each part of the Playability Bar, and what measures it?](https://github.com/jkenna-Colgate/rhyme-bee/issues/225).
Rejected for the two reasons above: a Session that stopped early reads as one
that could not find the word, and the move shrinks Puzzles by feeding itself.
That same decision's move to Answer, on a share of one day's Sessions, is
replaced by the pooled evidence here.

**Moves in both directions, kept from shrinking a Puzzle below the size band.**
Bounds the shrinking without stopping it, so days drift toward the band's
floor.

**The editor's verdict beats the evidence.** The maintainer's ruling: the
verdicts in this file were made by judgment alone, and evidence is stronger.

**The newest row wins, whoever wrote it.** It looks like a way for the editor
to correct the job, but the job's next run sees the same evidence and writes
the move again, so the correction lasts a month.

## Amendment, 2026-11-19: the threshold moved, and the override still stands

Recorded here after the fact. The decision was made on 2026-11-10 in
[ADR-0003](./0003-word-prevalence-not-corpus-frequency.md), whose amendment
said this ADR was unchanged. Its argument is unchanged; two of its statements of
fact are not.

**The threshold is 1.00, not 0.0.** "Why not move the threshold instead" ruled
that the line stays at 0.0 or nudges no further than 0.5, and gave the words
just under 1.0 (`assuage`, `tryst`, `linchpin`, `tome`) as the collateral that
made a move to 1.0 destructive. That argument assumed those words belonged among
the Answers because they are widely recognised. The Tier sitting tested the
assumption directly: the maintainer marked 150 Answers for Retrieval with the
knownness hidden, and B (a player would not produce it) was the majority in every
band below 1.00 and in none from 1.00 up
([#310](https://github.com/jkenna-Colgate/rhyme-bee/issues/310)). So the words
this ADR called collateral are Bonus Words by the same test the override layer
exists to serve, and the Answer line is **1.00** (`ANSWER_LINE` in
`src/verdict.ts`, moved in
[#311](https://github.com/jkenna-Colgate/rhyme-bee/issues/311)). The table of
Answers demoted at each threshold is kept as the measurement it was.

**The override is still the lever for a ranking inversion.** Moving the line
fixed a miscalibrated line, which is the one thing a line can fix. Prevalence
still ranks `misadjust` above `readjust`, and no line closes that; a per-word
verdict in this file does.

**The `answer-rare` sentinel is 1.1, not 0.6.** It stays boxed between the
two lines, which both moved: the Answer line (1.00) below it and
`rareKnownnessCutoff` (1.278, ADR-0006 amended 2026-11-10) above. The margin is
still narrow, a few hundredths either side, and `checkTierSentinels` covers a
nudge beyond that (`src/tierOverride.ts`). Likewise, the `none` row's "measured
below 0.7" now reads "below the rare line", which is 1.278.

**Each day's evidence acts alone.** A word on two Rhyme Keys (`excuse` on the
`booze` and `juice` days) would be moved by one day and moved back by the
other. 1,205 scheduled Answers rhyme on more than one Rhyme Key.

**A move waits for the Judge.** It would also catch a wrong reading, but it
adds a second use of the model to the loop and stops every move whenever the
Appeals job stops.

**A move to Bonus Word on only the Sessions that reached Laureate.** Raised in
[What holds the Reachability floor with nobody there?](https://github.com/jkenna-Colgate/rhyme-bee/issues/251)
as an answer to the stopped-early reason: a player who reached Laureate was
plainly trying, so the Answers such players rarely find are ones few produce.
As stated it still feeds itself, because Laureate is a share of the maximum
Score the move lowers. Judging who reached Laureate against the Tiers without
the job's own moves would make it slow itself down instead. Rejected for now
as more than the evidence can carry: with a handful of players it would wait
years for its first move, and it needs a guard against its own loop. It is the
shape to start from if a move to Bonus Word is ever revisited, and Reachability
stays measured and not held until then.

## Amendment, 2026-12-30: a verdict is recorded without a prevalence figure

Settled in [#360](https://github.com/jkenna-Colgate/rhyme-bee/issues/360). No
verdict moves and no word changes Tier.

Each row used to hold what prevalence said about the word when it was ruled on.
The norms are licensed and go into no public repository
([ADR-0013](./0013-adjudication-never-crosses-the-network.md)), so
[#214](https://github.com/jkenna-Colgate/rhyme-bee/issues/214) blanked the
figures before this repository went public. The code that wrote them stayed, and
every Batch and every verdict in the Tier picker added more. The column is now
gone, its writers with it, and a test fails if a committed row holds a number.

**An empty cell used to mean something, and nothing replaces it.** It said the
word had no prevalence row, which told a gap in the lemmatiser (`bolder`) from a
genuine disagreement with the data (`counterthrust`). #214 blanked every figure,
so for the rows of that time it was already lost. Whether a word has a
prevalence row is read from the norms, and the Tier picker still shows it on
screen, which publishes nothing. The build never used the column: a withdrawn
verdict (`none`) takes the word's value from the norms.
