# UI refresh: handoff, 2026-12-17

**Start here.** The work is filed under #328: #329 look, #330 wording, #333 a page of bees to choose from, #331 bee,
preview and favicon, #332 animation. `round4.html` is the prototype to match, except for its
bee and the look of the underline: for those, match `bee-final.html`. No game code has
changed. The issues hold the decisions; this file holds how they were reached.

This folder is on the pushed branch `prototype/328-ui-refresh`. On `main` it is gitignored, so commit changes to that
branch, never to `main`.

**Next (2026-12-17):** the look and wording (#329, #330) are merged and live, and the bee is chosen (#333). Left: #331 (bee,
link card, favicon) and #334 (Rank badge), which can run side by side, then #332 (animation), which needs #331. Each
ticket stands on its own. Worth knowing:

- **Worktrees are ready,** with packages, `dist-data/` and these mocks: `.claude/worktrees/look-328` on
  `feat/331-bee-card-favicon`, and `.claude/worktrees/badge-334` on `feat/334-rank-badge`. Both are cut from `main` after
  #335, hold no commits and are not pushed.
- **#331:** the shared Rank page (`web/sharePageRenderer.ts`) has its own markup and its own 🐝 in the title. Replace both.
- **#334:** stop after two or three versions and let the maintainer pick.
- **Show the maintainer the result before opening a PR.** Merging to `main` deploys.
- **Check:** on first load in headless Chrome the Start button shows its focus ring with no key pressed. Find out whether
  a player sees that too, since the bee will sit on that button.

## Decided by the maintainer

- **Scope:** the game and the shared Rank page. Not the Editor's Pass.
- **Look:** combine two of the mocks. C (Puzzle page) for the playing page: its layout, its "professional and firm"
  feel, the Rank ladder listed in full. A (Flight path) for the feel: the blues and the bee. A as drawn is "a little
  bit too childish". B (yellow poster) is out.
- **Link preview:** A's card, liked a lot. Line: "How many rhymes can you find for one word?" ("the clearest one
  about what the game is"). The first line offered, "One word. Every rhyme you can find.", read like an AI ad:
  avoid that cadence in all copy.
- **Start animation:** the three with the bee stay (flies across, lands on the word, underlines the word). The card
  flip is out. Favourite: landing on the word. The player gets one of a few variations on opening the game.
- **The bee needs a better drawing.**
- **Phones need their own animations.** On the phone size the trails looked squished, and the landed bee covered the
  date behind it.
- **The 🐝 emoji in the title stays**, on purpose, for now. It lives in `.shell__brand::before` in `web/src/styles.css`.
- **Wants gone:** the AI-looking UI. Rounded boxes first; the session also named the cream background, a bordered
  white card round everything, pill buttons, tiny spaced capitals as labels, and the four stat tiles.

## Fixes agreed to go in the same build

- `LoadError` in `web/src/App.tsx` tells players to run `npm run build:index`.
- `web/sharePageRenderer.ts`: an em-dash in `PREMISE`, and colours of its own (`#f7f2e7`, `#2c2a26`) and a pill button.
- No favicon (`/favicon.ico` is a 404 live).

## Constraints found

- **Speech comes first, inside the tap handler.** iOS plays the voice only from the gesture (`start()` in
  `web/src/PuzzleView.tsx`, #116). The animation follows it and never delays it. Recommended, not yet confirmed:
  skip the animation under `prefers-reduced-motion`.
- **The front page has no Open Graph tags.** A card needs absolute URLs, so `web/index.html` needs the origin that
  `web/vite.config.ts` resolves as `shareOrigin`. `web/badgeRenderer.ts` already rasterises SVG to a 1200x630 PNG at
  build time (resvg), and is the pattern to follow.
- **Previews are cached for a long time,** so the card names no Seed Word and no date (same reason as
  `sharePageRenderer.ts`).
- **No bee imagery in Rank names** (`src/scoring.ts`). A bee beside the ladder is not a Rank name.
- **The shared badge shows no progress, deliberately** (`web/badge/template.svg`). That rule is about the badge, not
  the player's own screen.
- `web/src/__tests__/brand.test.ts` reads the title in `web/index.html`.

## Why the mock animations break on a phone

`start()` in `index.html` builds its paths from shares of the stage's width and height, so a narrow tall screen
squashes the loops. Draw the loop at a fixed size and vary only the lead-in and exit, with separate phone paths. For
the landing: a smaller bee, room kept above the word, and a check against whatever sits above it (C's date line).

## Round 2 verdicts (`round2.html`), 2026-12-17

- **Bee:** ink-drawn, but a bumblebee. Round 2's ink bee "looks more like a wasp", "kind of scary".
- **Blue:** white page with the blue panel. It "draws the attention right where it should be, which is the answer box".
- **Title letters:** A's rounded ones (Caprasimo), the same in the game and on the link preview.
- **Title bee:** the drawn bee replaces the emoji.
- **Before Start:** the bee sits on the button. **Variations:** random each opening, landing about 3 in 5.
- **Reduced motion:** no flight, the bee is already on the word.
- **Motion:** landing on a computer "pretty much there", flying across "great". Underline on a computer "way too
  jittery"; on a phone it was the best of the phone ones. Phone flights still "smushed and squished". The change from
  start page to playing page needs a "more smooth and direct relationship with the bee flying". Its feet sat off the
  letter.

## Round 3 mock (`round3.html`), 2026-12-17

`shots.mjs` takes exact-time screenshots of it (a fake clock). Worth carrying into the build:

- **The bee changes the page** (`start()`): each old word goes and each new piece comes as the bee's reach gets to it.
  The blue panel is one panel throughout and eases from the first shape to the second.
- **The Seed Word's letters rise as the bee passes.** Complete by about 0.5 s in the landing, about 1.3 s in the
  underline. The game means the word to be spoken and written together (`StartGate`'s comment), so this is a trade.
- **Loops are a fixed size** and the bee rolls right round with them. It turns about only once, coming back to land.
  Round 2 turned it edge-on twice a loop, which probably caused some of the "squished" feel. The phone landing has no
  loop: one wide sweep.
- **It lands on the last letter, or the one before when that is taller** (`landingLetter`), at a spot measured from the
  letter's ink (`standingPoint`), with its feet gathered (`LEGS.sit`).
- **The phone keyboard takes the bottom half.** The answer box has `autoFocus`, so it should open on the start tap (not
  checked on a real phone). Every phone flight stays above it. Found words come before the ladder on a phone.
- Frame timing was steady in rounds 2 and 3 alike (headless, 4x CPU slowdown), so round 2's choppiness was the motion:
  fast bobbing, wings beating out of step with the screen, and quick turns.

## Round 3 verdicts, 2026-12-17

- **Bee:** gold stripes, but "horrifyingly detailed", like "an actual bug on my screen". It should be "a little bit cute".
  Liking the newspaper look was never a wish for a realistic insect.
- **Seed Word's letters:** newspaper. **Speed:** calmer, "looks way better".
- **The animation ticket** must use the prototype as reference only. No prototype code in the game: the maintainer wants
  robust code.

`round4.html` is round 3 with a cuter bee and the calmer speed as default.

## Round 4 verdicts, 2026-12-17

- **Bee:** "No. But it's getting closer." A new agent makes many versions to choose from (#333).
- **Underline:** write the word sooner. It now finishes about 1.3 s after the tap on a computer and 1 s on a phone (it was
  2.2 s and 1.7 s); the rest of the flight keeps its pace. The maintainer has not seen this version yet.

## Bees to choose from (`bees.html`), 2026-12-17

The maintainer's feedback before this page was made, dictated ("B" is "bee", "Mach 1" is "mock 1"). It overrides #333
where they differ, so no bumpy edges, and mock 1 rather than round 4 is the one to beat:

> "My opinion on the most recent B is it looks too bumpy. Kind of looks like a cloud. Honestly, the original B from Mach
> 1, Prototype 1, I like the best. And just kind of like a more refurbished, polished version of that B, I think would be
> great. So that could be one of the versions, and then maybe the agent could throw in some crazy ones for me to look at,
> but it shouldn't be realistic. I don't like realistic. Maybe do like a black and white B."

`bees.html` opens by double-clicking and needs no network. All the bees are side by side at the top, then all of them on
the word, then each one at four sizes, on the word, on the link card, beside the title, in a browser tab and in pieces.
"Make them fly" beats the wings and swaps the legs.

- **Mock 1:** the `BEE` from `index.html`, unchanged. Round 4 is there too, small, for comparison.
- **Mock 1 polished:** A Tidied, B Plump, C Brush.
- **Black and white:** D Newsprint, E Stamp, F Talkie (1930s cartoon, stands upright).
- **Adventurous:** G Quote (speech bubble, quotation marks for wings), H Letter B, I Wind-up (a key that turns), J One
  line, K Big head, L Gumball, M The Bard (ruff, and a pen nib for a sting).
- **Dropped:** a very long bee (a caterpillar at small sizes) and a cut paper one (looked like an ant).

Feet sit on measured ink: the top of the bold `d` is flat, 0.712 of the font size up, and only 25 drawing units wide at
phone size, so standing feet keep within 12 units of the middle.

### Verdict on `bees.html`, 2026-12-17

> "tidied. letter A is definitely the winner. However, I do like C or brush. maybe We could do a second round. As a
> runner-up, I like the Bard idea. the stinger being an ink nib is a genius idea. it also brings it back to the idea that
> this is a rhyming game so you could add some versions of these three ideas in the second round"

So A is the base, with C's brush line and M's pen nib to mix in. The other ten are out.

## Bees, round 2 (`bees2.html`), 2026-12-17

Same layout as `bees.html`. A, C and M unchanged at the top, then nine new bees, each changing one thing.

- **Which nib, on A with nothing else changed:** 1 Nib (middle size, white), 2 Quiet nib (small and black), 3 Gold nib
  (large), 4 Steel nib (large, white), 5 Ink drop (4 with a drop).
- **C's brush line on A:** 6 without the nib, 7 with it.
- **More of the Bard, on 1:** 8 the ruff, 9 the moustache and beard.

It also has stills of 4 and 7 writing the line under `cloud`, as dots and as a solid line of ink: a choice for #332.

Worth carrying into the build:

- **The nib's tip is where the trail starts** (`tip` on each bee). The nib is a part of its own, like the wings.
- **The slit and hole show at phone size only on the large nibs.** At 24px no nib reads as one, so a favicon could keep
  A's plain sting.
- **Long Seed Words need smaller lettering on a phone.** With round 4's sizes and a 390px screen, 8 of the 259 scheduled
  Seed Words are already wider than the blue panel allows (`microbiologist`), and a large nib would be cut off on 13
  (A's own sting on 8). Size the word so that about 45px is left to the right of the letter the bee stands on.

### Verdict on `bees2.html`, 2026-12-17

> "I like 8, the bards ruff, smallest litte note: theres only two black bands across the bee, but I like three like in the
> tidied version, I think its okay if the ruff goes over the third line. lets go solid on the line and make it fade away
> similar to a laser tool on a white board app."

## The bee (`bee-final.html`), 2026-12-17

**The reference for #331 (the drawing), in place of every earlier bee, and for how the underline's trail looks (#332), in
place of `round4.html`.** The other two flights keep their dotted trails.

- **The bee** is 8 with A's three black bands, exactly where A has them, and the ruff drawn over the third. The ruff sits
  2.5 drawing units further forward than in 8 (about 1px at phone size). Left where it was, it hid so much of the third
  band that the band looked like the ruff's own edge, and a small bee still seemed to have two. Nothing else changed.
- **For the browser tab,** the plain bee (A) is offered at 24px, because the nib and the ruff cannot be made out there.
  The maintainer agreed.
- **The underline is playable,** at phone and computer size, with three fade lengths and slow motion. It uses round 4's
  pace and waves. The nib's tip, not the bee's middle, follows the path.
- **How the line fades:** each spot of ink keeps its own age. It holds, then thins and fades, so the first spot written is
  the first to go and the fade runs along the line after the bee. Nothing is left at the end, unlike round 4's dots,
  which stayed. The ink starts and stops with the word: the nib lifts just past the last letter, and the way in and the
  way out leave no trail.
- **Fade length:** 2.2 seconds, chosen by the maintainer over 0.8 and 1.5. The ink outlasts the bee on a phone, and that is
  accepted.
- **Verdict:** "yes the bee is beautiful. I like the solid line i like 2.2 seconds."
- The bee comes in from the left here. In the game it starts from the Start button, as in round 4.
