/** Where a letter's ink is, as shares of the type size, which hold at any size the word is set in. */
export interface LetterInk {
  /** How far above the baseline the ink reaches. */
  top: number;
  /** The middle of the ink's topmost edge, across from where the letter starts. */
  middle: number;
  /** How far below the top of the letter's box the baseline is. */
  baseline: number;
}

export interface InkFont {
  weight: string;
  family: string;
}

export function fontOf(style: CSSStyleDeclaration): InkFont {
  return { weight: style.fontWeight, family: style.fontFamily };
}

const SIZE = 200;
const measured = new Map<string, LetterInk | null>();

/** Read off the letter drawn on a canvas, since a letter's box says nothing about its ink. */
export function letterInk(letter: string, font: InkFont): LetterInk | null {
  const key = `${font.weight} ${font.family} ${letter}`;
  if (!measured.has(key)) measured.set(key, measure(letter, `${font.weight} ${SIZE}px ${font.family}`));
  return measured.get(key)!;
}

function measure(letter: string, font: string): LetterInk | null {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE * 2;
  canvas.height = SIZE * 2;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.font = font;
  const left = SIZE / 2;
  const baseline = SIZE * 1.4;
  context.fillText(letter, left, baseline);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const inked = (x: number, y: number) => data[(y * canvas.width + x) * 4 + 3]! > 120;

  let top = -1;
  const across: number[] = [];
  for (let y = 0; y < canvas.height && (top < 0 || y < top + SIZE * 0.05); y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (!inked(x, y)) continue;
      if (top < 0) top = y;
      across.push(x);
    }
  }
  if (top < 0) return null;
  const metrics = context.measureText(letter);
  return {
    top: (baseline - top) / SIZE,
    middle: ((Math.min(...across) + Math.max(...across)) / 2 - left) / SIZE,
    baseline: metrics.fontBoundingBoxAscent / SIZE,
  };
}
