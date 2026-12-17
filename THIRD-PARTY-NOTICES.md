# Third-party notices

This repository, and the game built from it, redistribute material from the
works below. Each entry reproduces the notice that work's licence requires be
retained, not a summary of it. Where a notice already ships beside the asset it
covers, the entry points there rather than duplicating the text.

Which upstream source feeds which build stage, and the licence status of every
source, is recorded in [docs/data.md](./docs/data.md).

Note that the built Rhyme Index ships **whole** to the browser, pronunciations,
word list, names and prevalence together, because adjudication happens in the
player's browser and never crosses the network
([ADR-0013](./docs/adr/0013-adjudication-never-crosses-the-network.md)). So
"redistributed" here covers the served artifact, not just the committed files.

## CMUdict (Carnegie Mellon Pronouncing Dictionary)

Used for pronunciations and stress markers. The bulk dictionary is pinned
rather than committed, but ARPAbet material plausibly derived from it is
committed in `data/supplement.dict` and `data/deferred-readings.jsonl`, and
pronunciations derived from it are compiled into the Rhyme Index served to
players. The licence is BSD-2-Clause and requires the notice below be retained
on redistribution in either form.

```
Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
The contents of this file are deemed to be source code.

2. Redistributions in binary form must reproduce the above copyright
notice, this list of conditions and the following disclaimer in
the documentation and/or other materials provided with the
distribution.

This work was supported in part by funding from the Defense Advanced
Research Projects Agency, the Office of Naval Research and the National
Science Foundation of the United States of America, and by member
companies of the Carnegie Mellon Sphinx Speech Consortium. We acknowledge
the contributions of many volunteers to the expansion and improvement of
this dictionary.

THIS SOFTWARE IS PROVIDED BY CARNEGIE MELLON UNIVERSITY ``AS IS'' AND
ANY EXPRESSED OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL CARNEGIE MELLON UNIVERSITY
NOR ITS EMPLOYEES BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Word prevalence norms (Brysbaert et al. 2019)

Used for knownness, which is the proxy the Answer and Bonus Word split is drawn
from. Values derived from the norms are compiled into the Rhyme Index and so
reach the browser, which makes this redistribution rather than use.

**No notice is reproduced here because the licence is unconfirmed.** The norms
are published for academic use, and academic-norms use is not a commercial
licence. This is recorded honestly rather than resolved: it is load-bearing for
the Tier split and is tracked as issue #5. See
[docs/data.md](./docs/data.md#sources-and-licences).

The bulk data is not committed to this repository, and
[ADR-0013](./docs/adr/0013-adjudication-never-crosses-the-network.md) keeps it
out of any public repository or bucket.

## Wiktionary, through Kaikki's Wiktextract dump

Used for General American transcriptions independent of CMUdict, which a
Batch reads offline to choose the scored Answers it puts to the Judge (#268).
The extract (`data/wiktionary.tsv`) is pinned in the private mirror and never
committed, and nothing from it is compiled into the Rhyme Index or served to
players. A pronunciation correction the maintainer writes after reading it is
an ARPAbet reading of a fact about a word, not Wiktionary text.

Wiktionary's text is licensed under the
[Creative Commons Attribution-ShareAlike 4.0 licence](https://creativecommons.org/licenses/by-sa/4.0/)
and the [GNU Free Documentation License](https://www.gnu.org/licenses/fdl-1.3.html)
([Wiktionary:Copyrights](https://en.wiktionary.org/wiki/Wiktionary:Copyrights)).
Attribution: the contributors to the English Wiktionary, https://en.wiktionary.org/.
The machine-readable extraction is Kaikki.org's, by Tatu Ylonen: "Wiktextract:
Wiktionary as Machine-Readable Structured Data", LREC 2022
(https://kaikki.org/dictionary/rawdata.html).

## Caprasimo and Old Standard TT (fonts)

The faces the game and the shared Rank pages are set in, served to players as
WOFF2. The files are the Latin subsets Google Fonts serves, as packaged by
Fontsource 5.3.1, and are unmodified here. The link preview card is set in the same
two faces, from `web/fonts/caprasimo/Caprasimo-Regular.ttf` and
`web/fonts/old-standard-tt/OldStandard-Regular.ttf`, which are the unmodified files
in the [Google Fonts repository](https://github.com/google/fonts). Both faces are licensed under the SIL Open
Font License 1.1. Each licence ships beside its font, at
[`web/fonts/caprasimo/OFL.txt`](./web/fonts/caprasimo/OFL.txt) and
[`web/fonts/old-standard-tt/OFL.txt`](./web/fonts/old-standard-tt/OFL.txt), and is
published with the game under `/fonts/`; neither is duplicated here.

## Cinzel (font)

Bundled in the shared-badge renderer as `web/badge/font/Cinzel-Variable.ttf`
and served with the badge image. Licensed under the SIL Open Font License 1.1,
whose text ships beside the font at
[`web/badge/font/OFL.txt`](./web/badge/font/OFL.txt) and is not duplicated here.
