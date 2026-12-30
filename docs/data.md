# Data pipeline

The Rhyme Index is a build artifact derived from four large, pinned sources and
a set of small, committed, hand-authored files layered over them. The four
sources are **not committed** (large, regenerable; see `.gitignore` and
ADR-0003/0004). `npm run sources:fetch` pulls them from a private mirror and
checks them against the committed `data/sources.sha256`, and the build refuses
to run on bytes that do not match, so a laptop and CI cannot build different
judges from one commit (#272, ADR-0013 amended 2026-10-26; see
[deploy.md](./deploy.md)). The build reads `data/` and writes the artifact to
`dist-data/`, and adjudication runs against that artifact with no network call
(ADR-0013).

```
data/                                         dist-data/            (uncommitted)
  cmudict.dict    pronunciations   (fetched)    index-<hash>.json     the built index
  words.txt       wordhood gate    (fetched)    index.manifest.json   which one is current
  names.txt       proper nouns     (fetched) -> dropped-report.json   why each word dropped
  prevalence.csv  knownness        (fetched)    derived-report.json   what gained a reading
  sources.json    pinned versions  (committed)
  sources.sha256  pinned bytes     (committed)
  demotions.txt, supplement.csv, normalisation-exceptions.txt,
  tier-overrides.csv, tier-moves.csv, unconfirmed-rhymes.txt
                  corrections      (committed, see below)
  schedule.json   the Schedule     (committed; the build may repair it)
```

The index is **content-addressed**: its filename carries a hash of its contents,
so a rebuilt judge is a new filename rather than new bytes under an old one, and
the artifact can be served immutably and still reach every player on the next
deploy. It also states its format, and the code refuses to load one in any other,
which a rebuild puts right. `index.manifest.json` names the current one. Nothing
reads the manifest at runtime — the web build reads it here and bakes the
filename into the bundle — and it is kept anyway as the upgrade path to a split
deploy. `scripts/shared/indexArtifact.ts` owns the naming and is what every reader resolves through; `web/README.md` has
the deploy half.

`dist-data/` is a working directory as well as a build output — the two reports
above live there, and so does every probe script anyone has written while chasing
a rhyme bug. **Only the current artifact and the manifest are published**, by
name, so nothing else written there ends up at a public URL. See
[deploy.md](./deploy.md).

The committed correction files are the permanent override layer. The build
merges them over the pinned sources, so they survive the rebuild: the
supplement's adds and stress corrections assert *readings* (ADR-0009), the
demotion list corrects *wordhood* (ADR-0011, amended), a Normalisation Exception
takes one appended reading off one word (#323), the Tier files set a word's
*Tier* (ADR-0015), and the Unconfirmed Rhyme list accepts a word without Points
on one Rhyme Key (#259). Each is a correction to a word, never to a day. The four
fetched sources are regenerable, so a hand-edit to `words.txt` or `names.txt` is
lost on the next fresh clone; that is the whole reason the demotion list exists
rather than an edit in place.

`data/` also holds committed records that the build does not read: the Batch
log (`batches.json`), Declines (`declines.txt`), the Judge's rulings and runs
(`judge-rulings.jsonl`, `judge-runs/`), the maintainer's labelled sets
(`judge-labels/`) and the readings the add path deferred
(`deferred-readings.jsonl`).

Build with `npm run build:index`, then `npm run histogram` to answer ADR-0004.

## Build stages

The pinned inputs pass through an ordered sequence of stages before the index is
constructed. The **order is a contract**, not an implementation detail: adding a
stage means choosing a position in this list and saying why. The whole order
lives behind one call, `manufactureIndexData` in `src/manufacture.ts`, whose
comments carry the same numbers, so `scripts/index/build-index.ts` cannot run a stage
out of turn, twice, or not at all.

| # | Stage | Code | What it asserts |
|---|---|---|---|
| 1 | Committed demotions | `src/demotions.ts` | *wordhood*: proper nouns and junk the upstream word list wrongly holds (#90) |
| 2 | Committed supplement | `src/supplement.ts` | *readings*: adds and corrections, each replacing what the sources give the word (ADR-0009) |
| 3 | Coverage derivation | `src/coverage.ts` | *readings*: composed from a known stem, for well-known words CMUdict has none for |
| 4 | Normalisation | `src/normalise.ts` | the *accent*: contrasts a General American listener cannot hear are erased (ADR-0010) |
| 4b | Normalisation Exceptions | `src/normalisationExceptions.ts` | *readings*: one appended reading taken off one word (#323, ADR-0011 amended 2026-11-14) |
| 5 | Tier layers | `src/tierOverride.ts`, `src/tierMoves.ts` | *Tier*: the editor's verdicts, then the moves from Session Records, then a locked verdict, merged over prevalence (ADR-0015) |
| 6 | Unconfirmed Rhymes | `src/unconfirmedRhymes.ts` | *acceptance without Points* on one Rhyme Key, read against the finished readings (#259) |

Demotion runs **first**, and is the only stage that *withdraws* wordhood. Placing
it ahead of the supplement makes it a correction to the pinned word list rather
than an override of the override: every stage below reads a corrected list, and
the supplement's standing refusal to launder a name into a word (stage 2) then
covers demoted names without knowing this stage exists. It is hand-curated and
bounded to words a human read — 9,133 words are in *both* upstream lists,
`heart`, `faith` and `joy` among them, so name-hood can never be allowed to
outrank wordhood wholesale.

Normalisation runs **after every stage that asserts a reading** because those
stages assert readings while it asserts the accent those readings are spoken in. A hand-authored correction is
therefore an input to the accent specification, never an exemption from it, and
so is a derived reading. Normalisation also runs **before any Rhyme Key is
computed**, so a verdict and the respelling shown beside it are derived from the
same reading and cannot disagree.

Stage 3 runs after stage 2 so a hand-authored reading always beats a composed
one, and it **never grants wordhood**: only stage 2 can introduce a word. Its
affix inventory (`src/affixes.ts`) is plain configured data, so widening
coverage is a data change; its candidate set is bounded to words that are in the
prevalence norms, already carry wordhood, are not names, and have no reading
yet. It is a single pass, so a derived reading is never itself a stem in the
same build. Everything it produced is listed in `derived-report.json`, with the
stem and the rule, so over-generation is visible.

The inventory holds **prefixes** (`un-`, `re-`, …) and **stress-neutral
suffixes** (`-ly`, `-ness`, `-er`, …), and the two carry different risk. A
prefix's phonemes sit *outside* the Rhyme Key, so a prefixed reading cannot
change a rhyme verdict; a stress-neutral suffix leaves the stem's stress alone,
which means the key runs *through* the suffix and a wrong suffix reading is a
wrong verdict. Suffix rules therefore refuse anything they cannot vouch for: the
composed key must be the stem's key extended, a geminate at the seam collapses
to one sound (`zestful` + `-ly` has one `L`), and a stem whose readings disagree
about where the stress falls is declined outright, because `articulate` the verb
and `articulate` the adjective are two words and `-ly` attaches to one of them.
The voicing-conditioned `-ed` and `-s` are not in the inventory yet.

Normalisation Exceptions (stage 4b) run straight after the rules they answer,
because the supplement is read in front of Normalisation and cannot take off a
reading Normalisation has not yet appended. Like every reading stage, they run
before any Rhyme Key is read.

The Tier layers (stage 5) touch only the prevalence map, so no adjudication code
learns that overrides exist; they come after coverage so that a fabricated
prevalence entry cannot wander into coverage's candidate set. The Unconfirmed
Rhyme list (stage 6) is no reading and no Tier, and runs last so it can drop a
line whose word now rhymes on its key by itself, and yield to a Demotion of the
same word.

Nothing downstream of the reading stages knows they exist: Rhyme Key
computation, respelling, tiering, Puzzle building, adjudication and curation all
receive ordinary pronunciations.

After the index is written, the build runs the Continuity check over
`data/schedule.json`, the one file in `data/` it may write: a day whose Seed
Word can no longer be pinned to its Rhyme Key is repaired there where it can be,
and counted as Free Play where it cannot (#256). The check never fails the build.

## Inputs

| File | Format | Purpose |
|---|---|---|
| `cmudict.dict` | CMUdict text (`WORD  P1 P2`) | pronunciations + stress |
| `words.txt` | one lower-case word per line | wordhood; **excludes names** |
| `names.txt` | one name per line | labels a rejection as Proper Noun |
| `prevalence.csv` | header with `Word`,`Prevalence` | knownness (lemma → score) |
| `sources.json` | `{ "<name>": "<version/url>" }` | **committed** pinned provenance |
| `sources.sha256` | `<sha256>  <file>` | **committed** checksums of the four fetched sources; the build refuses bytes that do not match (#272) |
| `supplement.csv` | `word,readings,date,by,note`, `#` comments | **committed** adds and corrections, the maintainer's and the Judge's: one row a word holding all its readings, and the newest row wins (ADR-0009) |
| `demotions.txt` | `<word> <reason>`, `#` comments | **committed** human wordhood corrections (#90) |
| `normalisation-exceptions.txt` | `<word> <ARPAbet reading>`, `#` comments | **committed** Normalisation Exceptions: each takes one reading Normalisation appended off one word (#323) |
| `tier-overrides.csv` | `word,verdict,measured,decided,note`, plus an optional `locked` column, `#` comments | **committed** the editor's Tier verdicts, written by the Editor's Pass; optional to the build (ADR-0015) |
| `tier-moves.csv` | `word,moved,finds,sessions,lower_bound` | **committed** Bonus Words moved to Answer from Session Records, written by `npm run tier:moves`; optional to the build, and absent until the first move (ADR-0015 amended 2026-10-25, #270) |
| `schedule.json` | JSON: the dealt days, with the size band and scoring settings they were dealt under | **committed** the Schedule; the one file in `data/` the build may write, when the Continuity check repairs a day (#256) |
| `unconfirmed-rhymes.txt` | `<word> <writer> <ruling> <confidence> <rhyme key>`, `#` comments | **committed** Unconfirmed Rhymes the Judge writes, accepted without Points on their key (#259) |
| `wiktionary.tsv` | `<word><TAB><IPA>`, `#` header | General American transcriptions from Wiktionary, read by a Batch's No False Accepts hunt only and **not** by the build (#268, `scripts/index/extract-wiktionary.ts`) |

`words.txt` is the wordhood authority and must exclude proper nouns, so CMUdict's
surnames do not leak in (ADR-0003). `names.txt` only affects the *reason* a
rejection carries, never whether a name is accepted — names are never valid.

The upstream word list does *not* honour that contract: it holds `heinz`,
`algiers`, `marx`, and `kate`. Because the gate tests wordhood before name-hood,
such a word was accepted as an ordinary Answer even when `names.txt` also held
it — being a known name never saved it. `demotions.txt` is where that is
corrected, one hand-read word per line, with the rejection reason the player will
receive.

## Sources and licences

| Source | Version | Licence |
|---|---|---|
| CMUdict | pin in `sources.json` | BSD-2-Clause ✅ |
| Word prevalence norms (Brysbaert et al. 2019) | https://osf.io/5fk8d/ | **Unconfirmed** ⚠️ |
| Common-word list (dwyl/english-words) | pin in `sources.json` | Unlicense (declared); provenance contested upstream ⚠️ |
| Names list (SSA baby names) | pin in `sources.json` | CC0 1.0 ✅ |
| Wiktionary, via Kaikki's Wiktextract dump | pin in `sources.json` | CC BY-SA 4.0 and GFDL; Batch-time only, never shipped ✅ |

✅ CMUdict's BSD-2-Clause notice must be retained wherever its material is
redistributed, which here means the committed ARPAbet in `supplement.csv` and
`deferred-readings.jsonl` as well as the served index. The notice text is
vendored in [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).

⚠️ The dwyl list ships the Unlicense, and that is what it declares, but its own
README says the list came from a now-dead InfoChimps dataset whose copyright it
says still belongs to them, and an upstream issue asking whether the repackager
had the right to relicense has no maintainer reply. The maintainer's defence
elsewhere is that a bare word list is not copyrightable subject matter, which is
probably right and is the real reason this is safe to use. The declaration is
recorded together with the contest rather than in place of it.

✅ The SSA names list is CC0 1.0: that is SSA's own assertion in its published
data inventory, which data.gov harvests. Independently it is a work of the US
federal government and so public domain in the US. The baby-names pages
themselves state no terms, which is why the inventory is the citation.

⚠️ The prevalence-norms licence is unconfirmed — academic-norms use is not a
commercial licence. This is load-bearing for the Answer/Bonus split and is
tracked as a human task (issue #5). Settle it before the tier split ships.
