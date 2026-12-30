import { describe, expect, it } from "vitest";
import { commentFindings } from "../commentFindings.ts";

function found(text: string, path = "src/example.ts"): string[] {
  const added = new Set(text.split("\n").map((_, i) => i + 1));
  return describeAll(path, text, added);
}

function describeAll(path: string, text: string, added: ReadonlySet<number>): string[] {
  return commentFindings(path, text, added).map(({ line, rule, matches }) => `${line} ${rule}: ${matches.join(", ")}`);
}

describe("the comment rules", () => {
  it("passes a comment that says only what the code cannot", () => {
    expect(found("// iOS Safari drops the focus unless this runs in the tap handler.\nfocus();\n")).toEqual([]);
  });

  it("flags every ticket reference on a line at once", () => {
    expect(found("const a = 1;\n// Rounds down, see #123 and #45.\n")).toEqual(["2 ticket: #123, #45"]);
  });

  it("flags a ticket in another repository and leaves an HTML entity alone", () => {
    expect(found("// Follows vitejs/vite#4120, and escapes a quote as &#39;.\n")).toEqual(["1 ticket: #4120"]);
  });

  it.each(["used to", "previously", "is now", "was renamed", "moved from"])("flags the history wording %j", (phrase) => {
    expect(found(`// The index ${phrase} a map.\n`)).toEqual([`1 history: ${phrase}`]);
  });

  it("flags history wording that wraps onto the next line, or starts a sentence", () => {
    expect(found("/**\n * The map used\n * to be built here.\n * Previously it was. */\n")).toEqual([
      "2 history: used to",
      "4 history: Previously",
    ]);
  });

  it("leaves \"no longer\" alone, which mostly describes the present", () => {
    expect(found("// A reply for a day no longer asked for must not land.\n")).toEqual([]);
  });

  it("does not read history into words that only contain it", () => {
    expect(found("// This nowhere near is nowhere reused to a fault.\n")).toEqual([]);
  });

  it("warns on a block over four lines, at its first line", () => {
    const fourLines = "// a\n// b\n// c\n// d\n";
    expect(found(fourLines)).toEqual([]);
    expect(found(`const x = 1;\n${fourLines}// e\n`)).toEqual(["2 long-block: 5 lines"]);
    expect(found("/**\n * a\n * b\n * c\n */\n")).toEqual(["1 long-block: 5 lines"]);
  });

  it("starts a new block at code, a blank line or a trailing comment", () => {
    expect(found("// a\n// b\n// c\nrun();\n// d\n// e\n")).toEqual([]);
    expect(found("// a\n// b\n// c\n\n// d\n// e\n")).toEqual([]);
    expect(found("run(); // a\n// b\n// c\n// d\n// e\n")).toEqual([]);
  });

  it("warns on a figure of two or more digits", () => {
    expect(found("// Covers 83 words, 3,625 readings and 0.35 of the Score in 300ms.\n")).toEqual([
      "1 figure: 83, 3,625, 0.35, 300",
    ]);
  });

  it("reads a list as several figures", () => {
    expect(found("// Drawn from 0,0 to 42,29.\n")).toEqual(["1 figure: 42, 29"]);
  });

  it("does not take a date for a figure", () => {
    expect(found("// Measured 2026-10-14, amended 17 December 2026, dealt on December 17.\n")).toEqual([]);
    expect(found("// Dealt 17 Dec 2026, and again on December 17, 2026.\n")).toEqual([]);
    expect(found("// Written 2026-12-30T10:00:00Z, or 2026-12-30T10:00:00.000-05:00.\n")).toEqual([]);
  });

  it("still warns on a figure beside a date", () => {
    expect(found("// On 2026-10-14, 431 words.\n")).toEqual(["1 figure: 431"]);
    expect(found("// In December, 1500 words were cut.\n")).toEqual(["1 figure: 1500"]);
  });

  it.each([
    "409: the ruling is stale",
    "a 413 is already sent",
    "the 405 sentence",
    "answers 500.",
    "a 500 with no body",
    "HTTP 200",
    "status 400",
    "returns 404",
  ])(
    "does not take the HTTP status in %j for a figure",
    (comment) => {
      expect(found(`// ${comment}\n`)).toEqual([]);
    },
  );

  it.each([
    ["200 words", "200"],
    ["500 of the Answers", "500"],
    ["400 MB", "400"],
    ["200ms", "200"],
    ["500%", "500"],
    ["200,000", "200,000"],
    ["a 404-word list", "404"],
    ["200 Rhyme Keys hold it", "200"],
    ["about 400 scheduled Seed Words", "400"],
    ["The pool holds 200.", "200"],
    ["A floor of 200 is enough", "200"],
    ["400 people", "400"],
    ["the 500 most common", "500"],
    ["500 to 431", "500, 431"],
    ["waits 200s", "200"],
  ])("still warns on %j, a quantity that shares an HTTP status's digits", (comment, figure) => {
    expect(found(`// ${comment}\n`)).toEqual([`1 figure: ${figure}`]);
  });

  it("does not take one digit, an ADR, a ticket or an identifier for a figure", () => {
    expect(found("// Up to 7, as ADR-0009 rules: sha256 over UTF-16 of U+2019 in ES2022.\n")).toEqual([]);
    expect(found("// See #1234.\n")).toEqual(["1 ticket: #1234"]);
  });

  it("warns on a count of sibling things written as a word", () => {
    expect(found("// All four routes and the five Vite plugins share this.\n")).toEqual([
      "1 count: four routes, five Vite plugins",
    ]);
  });

  it("starts counting at three", () => {
    expect(found("// Two Rhyme Keys share the two readings.\n")).toEqual([]);
    expect(found("// Two Rhyme Keys hold three readings.\n")).toEqual(["1 count: three readings"]);
  });

  it("does not take a number word on its own for a count", () => {
    expect(found("// Two is enough, one of three that ends here, and four of its keys.\n")).toEqual([]);
  });

  it("warns on deliberate and deliberately", () => {
    expect(found("// Deliberately loose.\n// A deliberate gap.\n")).toEqual([
      "1 deliberate: Deliberately",
      "2 deliberate: deliberate",
    ]);
  });
});

describe("telling a comment from text that looks like one", () => {
  it("does not flag a string, a template literal or a regex", () => {
    expect(
      found(
        [
          'const a = "// used to be #123";',
          "const b = `// used to be #123 ${a} /* previously #456 */`;",
          "const c = `\n// deliberately 12 of them\n`;",
          "const d = /\\/\\/ used to be #123/;",
          "const e = /[/*]#123/;",
          "",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("does not flag JSX text or a JSX attribute", () => {
    expect(
      found(
        'const a = (\n  <p title="// used to be #123">\n    // used to be #123 /* deliberately */\n  </p>\n);\n',
        "web/src/Example.tsx",
      ),
    ).toEqual([]);
  });

  it("finds the comments after and inside each of them", () => {
    expect(
      found(
        [
          "const a = `x ${b /* #1 */} y`; // #2",
          "const c = /`/; // #3",
          "const d = <p>it's {/* #4 */} `</p>; // #5",
          "/** #6 */",
          "function f(/* #7 */) {} // #8",
          "/** #9 */",
        ].join("\n"),
        "web/src/Example.tsx",
      ),
    ).toEqual(["1 ticket: #1", "1 ticket: #2", "2 ticket: #3", "3 ticket: #4", "3 ticket: #5", "4 ticket: #6", "5 ticket: #7", "5 ticket: #8", "6 ticket: #9"]);
  });

  it("reads past a shebang", () => {
    expect(found("#!/usr/bin/env node\n// #1\n")).toEqual(["2 ticket: #1"]);
  });
});

describe("looking only at the added lines", () => {
  const breaksEveryRule = "// It used to hold 64 words\n// in four files, see #123,\n// deliberately.\n// d\n// e\n";

  it("says nothing about an unchanged comment beside an added line", () => {
    expect(describeAll("src/example.ts", `${breaksEveryRule}run();\n`, new Set([6]))).toEqual([]);
  });

  it("counts only the added lines of a block that was already long", () => {
    expect(describeAll("src/example.ts", breaksEveryRule, new Set([5]))).toEqual([]);
  });

  it("flags a phrase that an added line completes, on the added line", () => {
    expect(describeAll("src/example.ts", "// The map used\n// to be built.\n", new Set([2]))).toEqual([
      "2 history: used to",
    ]);
  });
});
