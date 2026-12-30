/**
 * A fixture holds its slice as maps, to stay legible, and the build parses text
 * itself, so a slice is written back to text here. Every test index then runs all
 * the build's stages in the committed order.
 */

import { manufactureIndexData, type PinnedInputs } from "../manufacture.ts";
import type { Pronunciation } from "../phonology.ts";
import { RhymeIndex, type RhymeIndexData } from "../rhymeIndex.ts";

export interface FixtureSlice {
  pronunciations: Map<string, Pronunciation[]>;
  words: Iterable<string>;
  names?: Iterable<string>;
  prevalence?: Map<string, number>;
  demotions?: string;
  supplement?: string;
  tierOverrides?: string;
  tierMoves?: string;
  unconfirmedRhymes?: string;
}

function toCmudictText(readings: Map<string, Pronunciation[]>): string {
  const lines: string[] = [];
  for (const [word, prons] of readings) {
    prons.forEach((pron, i) => {
      lines.push(`${word.toUpperCase()}${i === 0 ? "" : `(${i})`}  ${pron.join(" ")}`);
    });
  }
  return lines.join("\n");
}

function toPrevalenceCsv(scores: Map<string, number>): string {
  const rows = [...scores].map(([word, score]) => `${word},${score}`);
  return ["Word,Prevalence", ...rows].join("\n");
}

function toWordListText(entries: Iterable<string>): string {
  return [...entries].join("\n");
}

function toPinnedInputs(slice: FixtureSlice): PinnedInputs {
  return {
    cmudict: toCmudictText(slice.pronunciations),
    words: toWordListText(slice.words),
    names: toWordListText(slice.names ?? []),
    prevalence: toPrevalenceCsv(slice.prevalence ?? new Map()),
    demotions: slice.demotions ?? "",
    supplement: slice.supplement ?? "",
    tierOverrides: slice.tierOverrides ?? "",
    tierMoves: slice.tierMoves ?? "",
    unconfirmedRhymes: slice.unconfirmedRhymes ?? "",
  };
}

export function buildSlice(
  slice: FixtureSlice,
  knownnessThreshold: number,
): { index: RhymeIndex; data: RhymeIndexData } {
  const { data } = manufactureIndexData(toPinnedInputs(slice));
  return { index: new RhymeIndex(data, { knownnessThreshold }), data };
}
