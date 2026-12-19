/**
 * The stem a word's knownness is read from, for the few words whose best-known
 * candidate stem is wrong: a common word that is the stem's spelling less a letter
 * (`hissed` is not `his`). Each line was read by a person off the words the rule
 * moves; never generated. Not a Tier verdict, which would go stale when the
 * Answer line moves.
 */
export const STEM_EXCEPTIONS: ReadonlyMap<string, string> = new Map([
  ["butts", "butt"], // not `but`
  ["hissed", "hiss"], // not `his`
  ["hisses", "hiss"], // not `his`
  ["putts", "putt"], // not `put`
  ["putted", "putt"], // not `put`
  ["severed", "sever"], // not `severe`
  ["severing", "sever"], // not `severe`
  ["suited", "suit"], // not `suite`
  ["lolling", "loll"], // not `lol`
  ["mattes", "matte"], // not `mat`
  ["steppes", "steppe"], // not `step`
  ["canvassed", "canvass"], // not `canvas`
  // Read off the moved-word list after the rule landed.
  ["canvasses", "canvass"], // not `canvas`, as `canvassed`
  ["canvassing", "canvass"], // not `canvas`, as `canvassed`
  ["enveloped", "envelop"], // the verb, not `envelope`
  ["enveloping", "envelop"], // the verb, not `envelope`
  ["psyched", "psych"], // `psyched up`, not `psyche`
]);
