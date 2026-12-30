# Reading manufacture is frozen; a correction lands in the data, not in a new rule

**Status:** amended 2026-07-30, 2026-10-07, 2026-10-14, 2026-10-16, 2026-10-26, 2026-11-02, 2026-11-14 and 2026-12-30. Reading manufacture is still frozen, now at seven normalisation rules, all built, and thirty affix rules. Stress promotion no longer stresses a vowel the syllabic consonant rule exposed (decided, not built). A name or a non-word the word list holds is corrected by a Demotion in `data/demotions.txt`, not in `data/names.txt` or `data/words.txt`, and the Judge writes a reading unattended only for a Missing Reading, never a Demotion. A reading Normalisation appended that is wrong for one word is taken off that word by a Normalisation Exception in `data/normalisation-exceptions.txt`, with no rule changed. Each appended reading records the reading it was made from, and only one so recorded can be excepted.

The build manufactures readings in two stages — coverage derivation
(`src/coverage.ts`, `src/affixes.ts`) composes a reading for a known word that
has none, and normalisation (`src/normalise.ts`) rewrites readings into the
accent the game claims. Both are shipped, measured and load-bearing. Neither has
ever had a stated endpoint, and that is the defect this ADR fixes.

**As of 2026-07-30 the rule set is frozen at three normalisation rules and thirty
affix rules.** No further rule is proposed, designed or landed. A pronunciation
that comes out wrong is corrected in `data/supplement.csv`, a name that reaches
the word list in `data/names.txt`, a non-word in `data/words.txt`.

The Rhyme rule is unchanged, again. ADR-0001 has never been amended by any of
this work and is not amended here. ADR-0010's admissibility test is not
loosened, tightened or retired — it still governs the rules that exist. This ADR
says only that no *new* rule will be brought to it.

## Why now, and why not on the ear

The motivating worry was that the rules were accumulating exceptions toward a
rule-per-word, and that the game was reproducing the failure of hand-written
grammars. Measured, that is false by two and a half orders of magnitude, and the
measurement is the reason this freeze is a scope decision rather than an
architectural retreat.

### The reach of the frozen set

Over the playable lexicon — every surface form in `data/cmudict.dict` that
passes the wordhood gate and is not a name — counting **words whose Rhyme Key
set changes**, which is the only change that can alter a verdict:

| | words |
|---|---|
| have a reading after the committed supplement | 51,321 |
| gain a reading from coverage derivation | **+7,433** (+14.5%) |
| have their Rhyme Key set changed by normalisation | **7,480** |
| — whose pre-normalisation key contained `AO` (the merge) | 1,874 |
| — the two appending rules | 5,606 |

Coverage derivation is thirty rules, the largest being `suffix:ly` (1,646),
`suffix:ness` (1,400), `suffix:er` (1,118) and `prefix:un` (882), the smallest
`suffix:est` (3). So roughly **fourteen thousand nine hundred word-level effects
from thirty-three rules — about 450 words per rule — against the thirty-five
hand-written entries in `data/supplement.csv`.**

Reproduce by building the index three times with `applyCoverage` and
`applyNormalisation` ablated, and diffing `rhymeKeyOf` over each word's readings.
The raw data is uncommitted (ADR-0003), so this cannot be a test in the suite.

### What the same measurement says against the rules

The reach is not free. ADR-0010's amendment already records that **6.8% of
stress promotion's key-gaining promotions override a shape CMUdict usually marks
unstressed** — `barbados`, `bimbos`, `burritos`, `clergyman`, `countryman`,
`dutiful` — and a further 37.2% land in a mixed band where CMUdict holds no
convention either way. The frozen set is high-reach and demonstrably imperfect.
Freezing it accepts that error rate rather than pretending it away, and the two
known groups inside it stay open as defects (#85, #86).

## Considered Options

**Keep going, driven by complaints.** Rejected — this is the status quo, and it
is the thing being fixed. Every rule has been individually justified and
individually measured, and there is still no state of the world in which the
work is finished. An unbounded backlog is a scope failure even when every item
on it is defensible.

**Revert the appending rules and hand-write their effect.** Rejected. It would
reintroduce the `bratwurst` and `viceroy` class the supplement was built to
heal, and replacing 14,900 word-effects by hand is thousands of supplement
lines. The rules are paid for; freezing costs nothing, reverting costs the
reach.

**Land the planned set (#69 perceptual normalisation, #78 voicing-conditioned
`-ed`/`-s`) and freeze after.** Rejected on ADR-0009's own reasoning — *don't
build the machine before you know the workload*. Roughly a week of machine has
been built and the workload has still never been measured. #69 is the largest
remaining rule and no evidence says it is needed. Landing it first is the exact
mistake that produced the backlog.

**Freeze permanently, with no reopening clause.** Rejected as overclaiming. The
evidence available to justify a permanent close is one maintainer's play, and a
maintainer who knows which words the game rejects is the most biased sampler of
them available. An ADR that claims more than its evidence gets falsified and
then stops being followed — including where it was right.

## The unfreeze clause

The freeze is **deferral backed by a stated trigger**, not a closure.

> A new reading-manufacture rule may be proposed only on evidence that **players
> other than the maintainer** are meeting a rejection class the frozen rules
> cannot reach, identified by class rather than by anecdote.

The instrument already exists: the dev feedback button files an issue with
puzzle and session context attached (#41, #43). The measurement discipline is to
press it on **every verdict that feels wrong, whether or not it gets fixed** — a
supplement line counts only corrections diligent enough to make, and the
rejections shrugged off are the ones a stranger meets.

A maintainer-only run buys the right to stop working on this now. It is not
evidence that the tail is empty, and this ADR does not claim it is.

## Consequences

- **Closed as won't-do:** #69 (perceptual normalisation), #78 (voicing-conditioned
  `-ed`/`-s`), #56 (Tier 1 coverage by affixation), #71 (the `-ule` family).
- **Still open, and not exceptions to this freeze:** #85 and #86 are defects in
  frozen code, and #75 pins a Seed to a real dictionary reading deterministically
  — a build whose output can shift between rebuilds cannot be approved the night
  before, so determinism is now an approval guarantee, not a curation nicety.
- **A correction is global or it does not happen.** Per-puzzle answer-set
  overlays are barred. A supplement entry is permanent infrastructure (ADR-0009)
  and applies to every Puzzle that word ever appears in; an overlay is dead the
  day its Puzzle ships. Global-only is what makes the maintainer's nightly
  workload decay instead of recur.
- **The correction sites are three, and they are named**: `data/supplement.csv`
  (readings and stress), `data/names.txt` (proper nouns reaching the word list),
  `data/words.txt` (junk with wordhood). A header in the supplement points at
  this ADR, because that file is where the temptation will actually be felt.
- **Every nightly fix triggers a full index rebuild**, which can shift the answer
  set of a Puzzle already approved. This is the accepted price of global
  corrections; approving one day ahead is what makes it visible.
- **`RULES` and the affix inventory are closed sets.** Adding to either is a
  change to this ADR, not a change to a list.

## Amendment, 2026-07-30 — the correction sites are four, and one of them is new

Naming `data/names.txt` and `data/words.txt` as correction sites was a mistake of
fact: **both are gitignored**, regenerable from pinned upstream sources
(ADR-0003), so a correction made there exists on one machine and no other. It
survives `npm run build:index` and nothing else — not a fresh clone, not a
second agent's clone, not review. That is the precise problem ADR-0009 wrote the
supplement to solve, and the supplement solves it only for *readings*: it adds
and overrides, and has no way to withdraw wordhood.

Attempting #90 against those two files surfaced this immediately, along with the
reason the correction is needed at all: the wordhood gate tests `words` **before**
`names`, so a word in both upstream lists is served to the player as an ordinary
Answer. `heinz`, `marx`, `rhodes`, `troy` and `kate` are all in both today —
`kate` being GLOSSARY.md's own illustration of a Proper Noun, and `ate` the
Tutorial's Seed.

The fourth site is **`data/demotions.txt`** (`src/demotions.ts`, stage 0 of the
build): one hand-read word per line with the rejection reason it earns,
`proper-noun` or `not-a-known-word`. Committed, so the correction outlives the
data it corrects.

**The reordering this looks like was considered and rejected on measurement.**
Letting `names.txt` supersede `words.txt` in the gate is a one-line change and
would fix every leaked name at once. It also demotes **9,133 words that are in
both lists** — 6,565 of which have readings and reach adjudication, 2,476 of them
Answer-tier — because the names source is SSA baby names, which is every string
given to five babies in a year: `add`, `air`, `apple`, `autumn`, `child`,
`faith`, `heart`, `hero`, `joy`, `you`, `young`. Restricting it to names absent
from the prevalence norms still sweeps 3,855 words, unreviewed, many of them
legitimate Bonus Words. The gate is words-first for a reason; only a curated list
may override it.

This amendment does not loosen the freeze. A demotion is data, it is global
(ADR-0011's own rule), and it manufactures no reading — the closed sets in
`src/normalise.ts` and `src/affixes.ts` are untouched. The demotion list is
**bounded by measurement**, not by taste: its entries are the names the #89
measurement surfaced and the one #51 reported. Widening it means measuring
again, and "make the names filter correct" remains barred as the unbounded
backlog it is.

## Amendment, 2026-10-07: two normalisation rules join the closed set

Settled in
[Which rhymes score, which are accepted without scoring, and which are rejected?](https://github.com/jkenna-Colgate/rhyme-bee/issues/232).
The freeze stands at **five normalisation rules** and thirty affix rules. Both
additions are decided and not built. The Rhyme rule is unchanged (ADR-0001,
amended the same day to name the substitution property both rules must keep).

### Weak "ih" and weak "uh" are one sound in a scoring Rhyme

After the stressed vowel of a Rhyme Key, `IH0` and `AH0` are read as each other.

It **replaces**, so ADR-0010 admits it only if the contrast is unavailable to a
General American listener and the guardrail set survives.

- **The contrast.** The source dictionary writes the same ending both ways. It
  has `abated` with one and `annotated` with the other (families of 397 and 78),
  `advises` and `arises` (96 and 21), `collection` and `direction` (53 and 2),
  `adaptability` and `accessibility` (40 and 66). None of those pairs rhyme
  today. The maintainer read 21 rows sampled evenly across the merges, the nine
  most doubtful included (`miracle` / `lyrical`, `momentous` / `prentice`,
  `rhesus` / `prosthesis`), and heard a rhyme in every one.
- **Reach.** 1,049 groups of families join; 5,024 Answer-band words gain rhymes;
  the largest family stays at 832. Eighteen scheduled Seed Words are inside a
  merge, and 208 Answer-band words now rejected on fifteen of them become
  Answers (`utility` for `facility`, `severity` for `sincerity`, `geologist`
  for `microbiologist`).
- **Guardrails.** Every committed pair sets a weak vowel against a full one or
  turns on the low-back merge, so none can move. That is an argument from the
  shape of the rule; the guardrail test has to confirm it when the rule is built.
- **Two pairs of scheduled days become one Puzzle:** `facility` with `utility`,
  and `personality` with `hospitality`. The schedule has to drop or redraw one
  of each.

It applies where a Rhyme is decided. The Weak Rhyme test (ADR-0020) still has to
see which weak vowel the dictionary wrote, so the build may not erase it from
the reading a Weak Rhyme is worked out from.

### After "eye", "ow" or "oy", "er" and plain `r` are read as each other

`AY`, `AW` or `OY` followed by `ER0` also reads with `R`, and the reverse. It is
what is left of "an extra or missing syllable": General American says `fire` and
`hour` with one syllable or two, and the dictionary writes `fire`, `hour` and
`flour` both ways but `expire` with plain `r` only and `higher` with "er" only.

It **appends**, in both directions, so ADR-0010 asks for its reach and its error
rate.

- **Reach.** 366 words gain a Rhyme Key, 316 of them in the Answer band, over 68
  keys. The largest family does not grow. On the schedule, 115 Answers on four
  Seed Words: `expire` 85, `purifier` 23, `hardwired` 5, `power` 2.
- **Error rate.** All 115 were read and one is wrong, `skier`. The fault is a
  source reading ("sky-r") that already scores for `expire` today. Off the
  schedule the rule joins `lawyer` and `destroyer` to `noir` and `boudoir`,
  which the source writes with "oy". The three readings are corrected in
  `data/supplement.csv`. The families off the schedule were read only in part.
- **Guardrails.** The nine committed pairs still refuse, and so do `fire` /
  `far`, `fire` / `fur`, `player` / `hair` and `lower` / `lore`.

### What was not made a rule

The `l` half of the same idea (a long vowel, weak "uh" and `l`, read without the
"uh") is not written. Most of it already ships as the vowel branch of the
syllabic consonant rule (`trial` for `mile`, `jewel` for `cool`). What that
branch misses goes in by hand: `gruel`, and seventeen plain `-s` and `-ed` forms
of words it already reaches (`dialed`, `fuels`, `vials`). With the three
corrections above that is 21 hand-written readings. Long e and long a before `l`
(`serial` for `meal`, `betrayal` for `male`) stay rejected, as the shipped
rule's own limit intends.

### The unfreeze clause was not met, and is not repealed

The clause asks for evidence that players other than the maintainer are meeting
a rejection class. Neither rule has it: no Appeal on file (189 rows, read
2026-10-07) is of either shape. Both were found by measurement while deciding
which rhymes score, and both are admitted on the maintainer's ruling.

The reason is the effort they belong to, running the game with nobody attending
it ([#218](https://github.com/jkenna-Colgate/rhyme-bee/issues/218)). A class
nobody Appeals still fails Trust for each player who meets it, and Appeals
understate any class whose rejection looks deliberate. The clause stands for
every further rule, and so does the discipline that made these two admissible:
reach measured, error rate stated, guardrails intact.

The supplement's header, which says "three normalisation rules", is corrected
when the rules are built.

## Amendment, 2026-10-14: the Judge writes readings with nobody reviewing them

Settled in
[How do a judge's corrections land with nobody reviewing them?](https://github.com/jkenna-Colgate/rhyme-bee/issues/238).
The supplement was written by hand, and ADR-0009 made it a human override for
that reason. It now has a second author: the Judge (GLOSSARY.md), in a Batch
or in the Appeals job ([ADR-0021](./0021-the-unattended-loop-calls-a-model-in-one-place.md)),
with nobody reading the line before it lands. The freeze is untouched. A line
the Judge writes is data about one word, global like every other correction,
and no rule.

### The one write it makes

The Judge writes a reading only on a **Missing Reading**: the word has no
reading at all, the Judge rules it a Rhyme at high confidence, the reading it
gives reaches the Rhyme Key under the engine's own rule, and a separate
question finds it a word rather than a name or a non-word. Nothing else it
rules writes a reading. An **Overrule** of a reading the engine has, and a
Missing Reading at medium confidence, are listed as Unconfirmed Rhymes, a
committed list keyed on the word and the Rhyme Key together (ADR-0017's
amendment says what each ruling does). Every write is listed in the run report.

Because the word had no reading, the write never has to choose between joining
and replacing (ADR-0017). That choice stays with the editor.

### The margin

Measured on two labelled sets of about 200 pairs each: five runs of `heldout-2`
and five of a fresh set cut on Rhyme Keys the Judge had never seen.

- **About 145 distinct pairs were written across both sets, and none is wrong**
  on the labels as they stand. That bounds the true rate near 2%.
- **On the maintainer's blind labels, 10 of 335 written pair-runs were wrong**,
  1.7% at the real mix. They were two pairs, `verbose` for `glucose` and
  `pedigreed` for `succeed`, both resting on a secondary stress the dictionary
  marks, and the maintainer took both rulings back after seeing the Judge's.
  They are counted apart for that reason.
- **The Judge's misses are systematic, not noisy.** 3 of 196 pairs flip across
  five runs, and it refuses `cruder` for `computer` in every one. Repeating a
  run cannot catch a systematic miss.

### Rejected

**Every run must agree.** It removed no wrong accept on either set and cost 9
right ones. Five runs of one model share its blind spots.

**A second model must agree.** It is the only check that answers a systematic
miss, and nothing measured is left for it to catch. The Appeals job runs one
fixed model on the maintainer's subscription, another Claude model likely
shares the first one's blind spots, and a model from elsewhere needs a key and a
margin of its own.

**Keep hard pairs out by a condition on secondary stress.** 30 of the 77 pairs
one run writes rest on a secondary stress, and all 30 are real Rhymes. A
condition aimed at two pairs is fitted to this data and not to the game.

**Let the rules decide without a model.** The prototype's hand-written rules
called 85 pairs a Rhyme and none is known wrong, which still allows a rate near
3.5%. Their "no Rhyme" was wrong on 7 of 47 pairs with no reading. The Judge
rules on every Candidate, which is how the margin above was measured, and the
rules remain a labelling tool.

**Write nothing unattended.** Every Missing Reading would wait as an Unconfirmed
Rhyme. A missing reading is the commonest Trust failure players meet
([#222](https://github.com/jkenna-Colgate/rhyme-bee/issues/222)), and this would
leave every one of them unscored until an Editor's Pass.

**Mark a reading in the supplement as unconfirmed.** A Tier belongs to a word,
so the mark would have to live on one reading and reach adjudication as "no
Points on this Rhyme Key only". The committed list of word and Rhyme Key pairs
does the same with no change to how readings are read.

**Ask about wordhood inside the rhyme question.** A third verdict in the same
prompt caught the names, and the Judge grew less sure of real Rhymes: on one
run of each set the real Rhymes it did not write rose from 3 to 7 per run to 11,
and from 2 to 4 to 6. Asked apart, the rhyme prompt stays the one measured.

### A Candidate never makes a Demotion

The Judge writes no Demotion from a Candidate. A word it finds to be a name or
a non-word, at any confidence, writes nothing and waits for the editor as a
suggested Demotion carrying its reason. The list stays hand-curated and bounded
by measurement, as the first amendment requires.

### What this does not settle

Everything above is about Candidates: words a player or a Synthetic Player
submitted that the game did not score. A doubtful Answer, a word the game
already scores that may be a name or may not rhyme, is found by hunting No
False Accepts, and whether a Demotion or a replacing correction may land on it
unattended is still open on
[#218](https://github.com/jkenna-Colgate/rhyme-bee/issues/218).

## Amendment, 2026-10-16: t and d are one sound before a weak vowel

Settled in
[Are t and d between vowels one sound in a scoring Rhyme?](https://github.com/jkenna-Colgate/rhyme-bee/issues/241).
The freeze stands at **six normalisation rules** and thirty affix rules. The
addition is decided and not built. The Rhyme rule is unchanged.

### A t or d after a vowel or `r`, before a weak vowel, is one sound

General American says both as the same quick tap, so `latter` and `ladder`,
`metal` and `medal`, `computer` and `ruder` sound alike. The rule reads them
as one sound wherever the tap falls inside a Rhyme Key: right after the
stressed vowel (`heating` / `leading`), after `r` (`quarter` / `disorder`), and
between two weak vowels (`charity` / `parody`). It never touches a t or d at
the end of a word or before a stressed vowel, so `seat` / `seed`, `eight` /
`aid` and `attack` / `adapt` stay apart.

Two places are left out, because the sound there is not the tap:

- **After "eye".** Many speakers say the vowel of `writer` differently from
  the vowel of `rider`, so the contrast is heard and the replace test fails.
  "Ow" was weighed the same way and joins (`shouted` / `crowded`).
- **Before a syllabic n.** `button`, `written` and `curtains` are said with a
  glottal stop, not a tap, so `button` / `sudden` stays apart.

It **replaces**, so ADR-0010 admits it only if the contrast is unavailable to a
General American listener and the guardrail set survives.

- **The contrast.** The maintainer said fifteen pairs aloud, one per stressed
  vowel (`nutty` / `buddy`, `eighty` / `lady`, `duty` / `moody`, `latter` /
  `ladder` and the rest), and the boundary cases after `r` and between weak
  vowels, and heard a rhyme in every one. The merged sound is respelled "d":
  `water` is "WAH-der".
- **Why not append.** An appended reading gives each affected word a second
  Rhyme Key that rhymes where the first does not, so every affected Seed Word
  fails to be heard one way. Thirteen scheduled days would stop pinning.
- **Reach.** Measured on top of the weak "ih" / weak "uh" merge above, since
  that is what it lands on: 297 groups of families join; 3,563 Answer-band
  words gain rhymes; the largest family stays at 876. The biggest join is
  `-ated` with `-aded` (457 Answers and 29). Thirteen scheduled Seed Words gain
  Answers, most on `cheerleader` (21 to 47), `centimeter` (+21) and
  `bloodletting` (+20). Leaving out "eye" costs about 360 Answers; leaving out
  the syllabic n about 70.
- **Guardrails.** The nine committed pairs still refuse, by the rule's shape
  and by measurement. The build adds rows for what it must keep apart:
  `seat` / `seed`, `eight` / `aid`, `attack` / `adapt`, `writer` / `rider`,
  `button` / `sudden`.
- **One pair of scheduled days becomes one Puzzle:** `centimeter` with
  `cheerleader`. `centimeter` keeps its place, and `cheerleader`'s goes to a new
  Seed Word through a Batch, with the two pairs from the merge above.

The syllabic consonant rule's appended readings keep their t (`metal` read
"met-l" stays apart from "med-l"). That costs nothing: the full readings
carry the join.

### The unfreeze clause was not met, again

No Appeal on file (189 rows) is of this shape, and the Synthetic Player offered
it three times in 225 runs (`ruder` for `computer`, `melodic` for `idiotic`,
`tiding` for `songwriting`). The rule is admitted on the maintainer's ruling,
for the reason given above: a class nobody Appeals still fails Trust for each
player who meets it. The maintainer's ruling of `cruder` for `computer` is a
Missing Reading as well: `cruder` has no reading, so the rule alone does not
score it.

The Judge is told every normalisation as a sound it must hear as one, since it
refused `cruder` for `computer` in five runs of five on the Rhyme rule as
written.

## Amendment, 2026-10-26: a vowel before `r` is written one way

Settled in
[Is a vowel before r one sound in a scoring Rhyme?](https://github.com/jkenna-Colgate/rhyme-bee/issues/254).
The freeze stands at **seven normalisation rules** and thirty affix rules. The
addition is decided and not built. The Rhyme rule is unchanged.

### Stressed "ee", "ay", "oo" before `r` are read as "ih", "eh", "uu"; and "a" too, before `r` and a vowel

CMUdict writes one General American sound two ways before `r`: `here` as "ee"
and `near` as "ih", `poor` as "oo" and `tour` as "uu", `plowshare` as "ay" and
`share` as "eh". Before `r` and a vowel it also leaves 65 Answer-band words
(`barbaric`, `particularity`) on "a" after joining nearly all the rest to "eh"
(`marry`, `merry` and `Mary` are already one). The rule reads each pair as one
sound wherever the vowel is stressed: at the end of a word, before a
consonant, and before a vowel (for "a", only before a vowel, so `car` and
`care` stay apart): `here` / `near`, `hearing` / `cheering`, `engineered` /
`beard`, `poor` / `tour`, `menswear` / `air`, `prairies` / `berries`,
`barbaric` / `generic`. It also turns the stray readings into one respelling,
so `here` and `beer` stop showing two ways.

It **replaces**, so ADR-0010 admits it only if the contrast is unavailable to a
General American listener and the guardrail set survives.

- **The contrast.** None of the four is a contrast in General American: no
  speaker tells "ee" + `r` from "ih" + `r`, or "oo" + `r` from "uu" + `r`.
  CMUdict already writes `mirror` and `nearer` alike, which settles the vowel
  before `r` and a vowel. The maintainer heard each pair as a rhyme, and
  `sure` with `tour` once `sure` is said "shoor".
- **Reach.** Measured on top of the decided weak "ih" / weak "uh" merge, the
  "er" after "eye" rule and the t and d rule: 109 groups of families join;
  869 Answer-band words gain rhymes; the largest family stays at 876. Eight
  scheduled Seed Words gain Answers, most on `engineer` (+14: `here`, `hear`,
  `tier`), `bioengineering` (+9: `hearing`, `peering`) and `cure` (+8: `poor`,
  `amour`, `velour`). No two scheduled days become one Puzzle.
- **Guardrails.** The nine committed pairs still refuse. The build adds rows
  for the contrasts next to the merge: `here` / `hair`, `fear` / `fair`,
  `fair` / `fur`, `poor` / `purr`, `tour` / `tar`.
- **Readings it exposes.** Joining "oo" + `r` to `cure` would score three
  wrong readings, corrected in `data/supplement.csv` rather than kept out of
  the rule: `voyeur` and `raconteur` end in "er", and `doer` is two
  syllables. `grandeur` stays: "GRAN-joor" rhymes with `cure`.

### What was not made a rule

**`poor` / `pour`**: "uu" + `r` against "or". General American speakers split
this word by word (`poor` and `your` often join `pour`, `cure` and `tour`
rarely do), and three Appeals on file are of this shape (`moored`, `toured`,
`unmoored` for `landlord`). As a replacement it would make `cure` and `core`
one Puzzle and add 104 Answers to `cure`; as an appended reading limited to
words without a "y" sound it still gives 133 words a second Rhyme Key,
`jury` for `category` among them. It stays word by word: such an Appeal is an
Overrule, so the Judge makes at most an Unconfirmed Rhyme and the editor
confirms one word at a time. `sure` said as "shore" is the same case. For
the same reason `poor` / `pour` is not a guardrail row.

### The unfreeze clause was not met, again

No Appeal on file (189 rows) is of the merged shape; the three above are the
unmerged one. The Synthetic Player produced 19 of the rescued words in 225
runs, all rejected (`here`, `hear`, `tier` for `engineer`; `hearing`,
`peering` for `bioengineering`; `engineered` for `beard`; `poor` for
`cure`). The rule is admitted on the maintainer's ruling, as the t and d rule
was.

## Amendment, 2026-11-02: stress promotion stops at a vowel the syllabic consonant exposed

Settled in a review of the second Batch (2026-11-02 to 2026-12-01), which
found the `cool` Puzzle holding `annual`, `manual`, `usual` and `virtual` as
Answers. The freeze stands at **seven normalisation rules** and thirty affix
rules: this narrows rule 3 and adds nothing. It is decided and not built. The
Rhyme rule is unchanged.

### Promotion needs a syllable the dictionary closed

Stress promotion appends a reading that stresses an unstressed full vowel in a
closed final syllable. It ran after the syllabic consonant rule, so it also
stressed a vowel that rule had *exposed*: `manual` is `M AE1 N Y UW0 AH0 L`,
the syllabic consonant drops the schwa to give `UW0 L`, and promotion makes it
`UW2 L`, a Rhyme for `cool`. From now on rule 3 promotes only a vowel the
reading closed before rule 2 ran. `module`, `nodule` and `schedule` keep
"ool" (their dictionary readings end `UW0 L`), and `-ual` words do not.

This reverses part of rule 3's own case. Its docblock names `ritual` among the
four words it was written for, and
[#86](https://github.com/jkenna-Colgate/rhyme-bee/issues/86) required that
`ritual` keep `UW L`. The maintainer ruled on 2026-11-02 that `ritual` does not
rhyme with `cool`, any more than `annual` does: nothing in the readings tells
the two apart, so they go together. With `ritual` out, the option #86 rejected
only because it lost `ritual` (rule 3 judging the reading before rule 2) is
this amendment, and it also removes #86's own cases (`clergyman`, `dutiful`,
`wearisome`).

- **Reach.** Measured approximately on the built index: about 33 words lose
  a Rhyme Key on three keys, 31 of them `-ual` words leaving `cool` (`annual`,
  `gradual`, `intellectual`, `ritual`), plus `habitual` and `ailurophile`. The
  approximation does not see #86's shapes, about 16 words more, all of them
  ones #86 wants gone. `cool` (2026-11-13) keeps about 55 of 88 Answers, in
  band, and no other scheduled day loses one. The build reproduces the figure
  before it lands.
- **Guardrails.** The committed set must survive untouched.

**Built, 2026-11-03 ([#290](https://github.com/jkenna-Colgate/rhyme-bee/issues/290)).**
"Closed before rule 2 ran" had two readings: never promote a vowel rule 2
exposed, or promote one whose consonants before the dropped schwa cannot
start a syllable (`subsection`'s "k-sh"). The maintainer chose the first, and
to fix its leftovers by hand rather than with a narrower rule: below about a
hundred words, a correction beats another rule's reach. Built, it took 71
words off a family on 19 keys: 36 `-ual` words leaving `cool` (33 of its
Answers; it keeps 56, in band), #86's shapes and their `-woman` kin (23),
and 12 others. Four of those were real rhymes and are corrected in
`data/supplement.csv` with the light stress they carry (`subsection`,
`rectangle`, `bifocal`, `orgasm`); `coarticulation` is left out of the
`-ation` family. No other scheduled day changes. The `-ual` words are now Weak
Rhymes for `cool`: accepted, with no Points.

Then, for consistency, the maintainer ruled that every `-ual` word gets the same
verdict. An "oo" before "-al" rhymes on `UW L` only when it carries the word's
main stress (`dual`, `cruel`, `accrual`, `renewal`, `fuel`), and otherwise it
does not. CMUdict marks a few with secondary stress, so they still scored for
`cool` after the rule change (`spiritual`, `contextual`, `textual`,
`unusual`). `data/supplement.csv` now writes their "oo" unstressed, and the
same for `actually`, `unusually`, `homosexuals` and `spirituals`. `cool` keeps
52 Answers.

### What was not made a rule

**Promotion's own errors on a weak ending.** The same review found
`gutless`, `flavorless` and `thankfulness` scored for `chess`, and `comment`
and `document` for `event`. No other rule is involved: CMUdict marks the
ending with a full vowel and promotion stresses it. The maintainer ruled those
no Rhyme, and ruled promotion right on `tribute` for `shoot`, `neon` for
`lawn` and `admire` for `hire`. A limit drawn from a handful of words is the
mistake [#211](https://github.com/jkenna-Colgate/rhyme-bee/issues/211) warns
against, so the rule's error rate is measured over every word it promotes
before anything is decided.

**Readings with the t dropped.** CMUdict holds `gentle`, `dental` and
`environmental` with their t dropped, and those readings put about 20 `-ental`
words in the `kennel` family. The maintainer ruled that they do not rhyme with
`kennel`. They are removed word by word in `data/supplement.csv`, which is
where this ADR says a wrong reading is corrected. Whether every t-dropped
reading should go (`twenty`, `winter`) is measured separately.

## Amendment, 2026-11-14: one appended reading can be taken off one word

Settled in [#323](https://github.com/jkenna-Colgate/rhyme-bee/issues/323): in
the Batch's ruling list a reading can be right while the reading Normalisation
appended to it is wrong, and there was no way to say so. The freeze stands at **seven normalisation rules** and thirty affix
rules: this adds no rule and narrows none. The Rhyme rule is unchanged.

### A fifth correction site, for one thing only

Until now a wrong appended reading had no correction site. The pronunciation
supplement is applied before Normalisation, so whatever is written there goes
back through every rule, and the variant comes back. The ruling list said as
much: it showed an appended reading unnumbered, with a note that it comes back
by itself.

A **Normalisation Exception** is a line in `data/normalisation-exceptions.txt`
(`src/normalisationExceptions.ts`) naming a word and one exact reading
Normalisation appended to it. The build applies the exceptions straight after
Normalisation: the word keeps the reading the variant was made from and loses
the variant. It is data, it is per word, and like a Demotion it carries no date
and no Rhyme Key, so it holds on every day the word appears on. It manufactures
no reading and changes no rule, so the closed set in `src/normalise.ts` is
untouched.

**Only an appended reading can be excepted.** A line naming a reading a
replacing rule produced, a reading the word was given directly, or a word's
only reading is refused and named in the build output, and the index is built
as if the line were absent. A reading a replacing rule produced is the accent
itself (ADR-0010 admits a replacing rule only where the contrast is inaudible),
so taking one off a word would put the word in another accent; a reading the
word was given is corrected in the supplement, where this ADR already sends it.
A line whose word no longer holds the reading is stale and is named too, as a
stale Demotion is.

Whether a reading was appended is told the way the index already tells it (until
the amendment of 2026-12-30), by its shape against an earlier reading of the
same word (`isGeneratedVariantOf`). That test is a little loose on purpose: a word the dictionary writes both ways
(`fire`) has its second reading taken for appended. So an exception can take
that reading off too. The ruling list marks the same readings as appended, and
using one test in both places is what stops the list writing a line the build
then refuses.

The reading a Weak Rhyme is worked out from goes with the excepted one, so the
word is not left accepted on the variant's unmerged form.

### Who writes one

The Batch's ruling list, and a hand edit. In the list an appended reading is
now numbered like the others and still marked. A keep that holds the reading it
was made from and leaves it out writes the exception; a keep of both writes
none; a keep of the appended reading without a reading it was made from is
asked again. Taking an exception back is a hand edit to the file. The Editor's
Pass does not write one yet.

### What was not made a rule

**Narrowing the rule instead.** Each of these words is a place where an
appending rule goes a little too far. Narrowing the rule to miss them is the
move [#211](https://github.com/jkenna-Colgate/rhyme-bee/issues/211) warns
against: a limit drawn from a handful of words, with a blast radius nobody has
measured. Where a rule's own error rate has been measured and a limit holds
across the family, the rule is amended, as on 2026-11-02. The exception is for
the leftovers.

## Amendment, 2026-12-30: an appended reading records what it was made from

Settled in [#365](https://github.com/jkenna-Colgate/rhyme-bee/issues/365), built
in [#374](https://github.com/jkenna-Colgate/rhyme-bee/issues/374). No rule is
added or changed, and no verdict moves. This replaces the test of 2026-11-14 that
told an appended reading by its shape.

**Why there was a guess.** [#75](https://github.com/jkenna-Colgate/rhyme-bee/issues/75)
needed to know which readings a Seed Word may be pinned to. Appended readings
came after the ones they were made from, so shape and order could tell them
apart with no change to the stored data, and a wrong guess only refused a Seed
Word. #323 then used the same guess for the Normalisation Exceptions, so that the
ruling list never writes a line the build refuses. That agreement is the part
worth protecting, and it does not need the guess.

**What is recorded.** Normalisation keeps, for each reading it appends, the
reading it made it from, and the index carries that to the browser, where a Seed
Word is pinned. The build's exceptions, the ruling list and pinning all read that
one record. The rule's name is not recorded, because nothing in the game uses it.
Where two readings would each make the same one, the first is recorded. Where an
exception takes off a reading another was made from, the one left is held as made
from the reading before it. An index built before this is refused, not read as
having no appended readings.

**What changes.**

- A reading the dictionary gives is no longer taken for appended because another
  of the word's readings would make it. 100 word and key pairs may now be Seed
  Words (`cruel` on the key of `cool`, `fire`, `trial`), and `platinum` and
  `retinal` no longer may on the reading Normalisation appended, whose shape the
  guess missed.
- **An exception can no longer take off a reading the dictionary gives.** That is
  the supplement's job. `turret` was the one line that did: CMUdict gives it a
  reading of one syllable, and a supplement row now holds the other alone.
- For `fire`, given both ways, a supplement row is not enough by itself: either
  reading makes the other. So a keep in the ruling list that leaves out a given
  reading writes the row, and an exception for it when the readings kept would
  make it again.

## Appendix: what the affix rules' limits were measured on

These figures stood in `src/affixes.ts` until 2026-12-19 and are kept here
because the frozen rules rest on them. Each was measured against the pinned
data, on different sets. The stem spelling order was measured over every CMUdict
word carrying a configured suffix whose stem the dictionary also holds (8,850
words); the appended `y` beside it, with no set of its own stated; adverbial `-ed`
on the sets its entry names; the stress disagreement and degemination in runs of
their own.

- **Stem spelling order.** Before a vowel-initial suffix, trying the stem with a
  silent `e` restored before the bare stem fixes 220 of the 858 words a
  bare-first order got wrong (`user` from `us`, `cutest` from `cut`). Before a
  consonant-initial suffix, restoring an `e` was dropped: every word it got wrong
  landed on a coincidental spelling (`holly` from `hole`, `harness` from `hare`),
  and the few it got right (`truly`, `duly`, `wholly`) CMUdict already reads. The
  undoubled final consonant is right 96% of the times it is the first match, and
  a final `i` restored to `y` 93%.
- **No appended `y`.** A stem with a `y` appended was the first match for 152
  words and gave the wrong Rhyme Key for all 152, because it keeps an `IY0` the
  derived word does not have (`astronomer` from `astronomy`). It is right only for
  suffixes that replace the `y`, and those (`-ist`, `-ity`) move stress and are
  not configured.
- **Adverbial `-ed`.** 41 of CMUdict's 48 `-edly` entries read the `-ed` as a
  syllable, and of 100 targets composed onto the participle instead, all 100 were
  wrong.
- **Stress disagreement.** Composing `-ly` and `-ness` on both readings of a stem
  whose readings disagree on stress put `articulately`, `desolately`,
  `adequateness` and eleven more into the `lately` family.
- **Degemination.** A prototype that kept both consonants at the seam put a
  doubled `L` in the Rhyme Key, a wrong verdict and not a cosmetic slip.

## Appendix: where a Normalisation Exception finds the Weak Rhyme's reading

This stood in `src/normalisationExceptions.ts` until 2026-12-19. An exception
also takes off the unmerged reading a Weak Rhyme is worked out from. Lining the
unmerged list up with the merged one by place is not enough on its own: on the
index of 2026-11-14, 431 words holding an appended reading had lists of one
length and 94 did not, because the weak-vowel merge had made two readings one
(`article`, written with either weak vowel). So either test finds it: the same
place when the lengths match, or each variant the merge turns into the excepted
reading when they do not.
