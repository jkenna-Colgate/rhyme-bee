# The Editor's Pass

The read of a Daily Puzzle before its date arrives, and the corrections that read
produces, made in a browser page that runs only on this machine
([ADR-0016](./adr/0016-the-editors-pass-is-a-browser-tool.md)). Nothing reaches a
player until step 6.

## 1. Start

From the repo root, on an up-to-date `main` with nothing uncommitted in `data/`:

```
npm run appeals:pull          # optional: bring down what players Appealed
npm run build:index           # only with no index yet, or after data/ changed
npm --prefix web run dev
```

Open <http://localhost:5173/editor.html>, or the port the dev server prints. It
opens on tomorrow, and the **Day** box goes to any other date.

If a date shows **Schedule / index disagreement** instead of a Puzzle, players
would silently get Free Play that day. Deal with that first: `npm run build:index`
checks every day and repairs one that no longer pins.

## 2. Read the Day tab

- **The Seed Word and its respelling.** The day is judged against that
  pronunciation, so a respelling you would not say is a finding in itself.
- **Answers and Difficulty, each against its band**: how long the day is, and how
  hard. Out of band is for your eye and stops nothing
  ([ADR-0012](./adr/0012-the-schedule-is-a-reviewed-artifact.md)).
- **The two word lists.** Look for an Answer nobody would think of, a Bonus Word
  anyone would, a name, a non-word, and a word that does not rhyme.

Click a word to rule on it. Each click writes to `data/` at once:

| Finding | Click | Undo |
|---|---|---|
| In the wrong list | **Bonus Word**, **Answer, common**, or **Answer, rare** for the rare bonus | Another verdict; **None** goes back to prevalence |
| Session Records should not move it to Answer | **Lock**, once it has a verdict | **Unlock** |
| A name, or not a word | **It's a name** or **It's not a word**: the player is told which, and the word goes from every day | Delete its line in `data/demotions.txt` |

The test for a Tier is whether a player hunting rhymes would come up with the
word, not whether they would know it
([ADR-0015](./adr/0015-tier-overrides-record-retrieval-not-recognition.md)).

A word that does not rhyme has no button. `npx tsx scripts/explore/lookup.ts <word>`
prints its readings and where they came from, and the fix is a hand edit, usually
in `data/supplement.csv`.

## 3. Compare a rhyme list

On the **Rhyme List** tab, paste a third-party list for the Seed Word, one word a
line or separated by commas. Words the day already holds are counted and dropped.
**Look up N words** sorts the rest into piles:

- **On our list, not on theirs**: our Answers they leave out. To read, not to act
  on: sometimes our reading is wrong, and often it is only their omission.
- **Has wordhood, no reading**: real words the game cannot pronounce, best known
  first. The missing rhymes are here. **Accept these N words** adds the whole pile,
  so paste only what you want added.
- **We read these differently**: words the game reads on another Rhyme Key. To
  change one, add it as in step 4.
- **Names and non-words**: demote a name the game still serves, and **Dismiss** the
  rest, which writes nothing.

## 4. Add what is missing

A word you noticed yourself goes in **Add missing words** on the Day tab: **Queue**
as many as you like, then **Submit**. Some readings are composed from two words the
game reads. The rest are asked of an agent on your Claude subscription, one at a
time and up to a minute each, and it is safe to leave that running. Each word comes
back as one of:

- **written**: the reading is in `data/supplement.csv`, for every day.
- **deferred**: the agent did not answer, or its reading misses the Rhyme Key. If
  that reading is how the word is really said, approve it there: the player is then
  told the word does not rhyme, not that it is not a word.
- **refused**: it is in the names list. One already in the day's lists is fine.
- **already reads**: nothing to add. If it is in neither list, it has no wordhood.
- **already reads, and not on** the key: if it does rhyme, press **It does rhyme
  with ...**, reload the page, and correct it from its Candidate as below.

## 5. Rule on what players and the Judge left

Candidates and Unconfirmed Rhymes on the day's Rhyme Key are on the Day tab. The
**Candidate Queue** tab has every Candidate, then the readings an agent did not
supply. The Judge's ruling, where there is one, is beside the word
([ADR-0017](./adr/0017-candidates-are-judged-in-the-editors-pass.md)).

- **Queue as an add**, for a word with no reading. Submit is on the Day tab.
- **Ask an agent to correct** a wrong reading, then **Replace** it if it is simply
  wrong, or **Join** the new one if both are really said. Approving writes, rebuilds,
  and says which days moved.
- **Confirm** an Unconfirmed Rhyme, so the word rhymes by itself. Left alone it
  stays accepted without Points.
- **Decline** the rest. The menu says what each of its three rulings writes.
- A word that rhymes as a Bonus Word wants a Tier, set from its day's word list.

## 6. Finish

Press **Rebuild and re-read** (what Submit says when nothing is queued) and read the
day again: one rare Answer can push its Difficulty out of band. If a Seed Word was
given a reading, the page says whether it still passes the Seed Word test. Then read
the diff and push to `main`, which is the deploy ([deploy.md](./deploy.md)):

```
git status
git diff data/
git add data/
git commit -m "Editor's pass 2026-12-30"
git push origin main
```

Go by `git status` and not only the **Status** tab, which leaves out
`data/unconfirmed-rhymes.txt` and `data/schedule.json`. A pass can change both: a
Decline shortens the first, and a rebuild repairs a day in the second.

To throw a pass away before committing, `git restore data/`. After the push, revert
the commit and push again, or [roll back](./deploy.md#rolling-back) first.
