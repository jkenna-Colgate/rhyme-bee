import { createRequire } from "node:module";
import type TypeScript from "typescript";

// Required and not imported: tsx is slow to load a module this size, and the hook pays for it on every edit.
const ts = createRequire(import.meta.url)("typescript") as typeof TypeScript;

export type RuleName = "ticket" | "history" | "long-block" | "figure" | "count" | "deliberate";

export const RULES: Record<RuleName, { severity: "fail" | "warn"; advice: string }> = {
  ticket: { severity: "fail", advice: "A ticket reference belongs in the commit message or the PR body." },
  history: { severity: "fail", advice: "What the code was before belongs in the commit message." },
  "long-block": {
    severity: "warn",
    advice: "Reasoning belongs in the PR body or an ADR; or rename and extract until the code says it.",
  },
  figure: {
    severity: "warn",
    advice: "A figure goes stale: put it in the ADR it justifies, or derive it in code or a test.",
  },
  count: {
    severity: "warn",
    advice: "A count goes stale: put it in the ADR it justifies, or derive it in code or a test.",
  },
  deliberate: { severity: "warn", advice: "An argument with a reviewer belongs in the PR body." },
};

export interface Finding {
  path: string;
  line: number;
  rule: RuleName;
  matches: string[];
}

interface CommentLine {
  line: number;
  words: string;
}

type Block = CommentLine[];

const LONGEST_BLOCK = 4;

const NUMBER_WORDS = "three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen";
/** Words that end in s, or that follow a number, without naming the things counted. */
const NOT_COUNTED = "is|was|has|does|this|its|as|us|always|across|of|or|and|to|in|on|at|by|for|that|which|who|the|a|an";

const MONTHS =
  "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
const ISO_DATE = "\\d{4}-\\d\\d-\\d\\d(?:T[\\d:.]+(?:Z|[+-]\\d\\d:\\d\\d)?)?";
const WRITTEN_DATE = `(?:\\d{1,2} )?\\b(?:${MONTHS})(?: \\d{1,2})?(?:,? (?:19|20)\\d\\d)?`;
const DATE = `(?:${ISO_DATE}|${WRITTEN_DATE})(?![\\w%]|[.,-]\\d)`;
/** Round numbers are mostly quantities, so these are a status only where the words before say so. */
const ROUND_CODES = "200|300|400|500";
const HTTP_CUE = "\\b(?:HTTP|[Ss]tatus(?: code)?|[Aa]n?|[Rr]eturns?|[Aa]nswers?) ";
const OTHER_CODES =
  "201|202|204|206|301|302|303|304|307|308|401|403|404|405|406|408|409|410|411|412|413|414|415|422|425|426|429|501|502|503|504";
const COUNTS_SOMETHING = `\\s+(?:of\\b|px\\b|[KMG]i?B\\b|(?!(?:${NOT_COUNTED})\\b)[A-Za-z]+(?<!s)s\\b)`;
const HTTP_STATUS = `(?:(?<=${HTTP_CUE})(?:${ROUND_CODES})|(?:${OTHER_CODES})s?)(?![\\w%]|[.,-]\\w|${COUNTS_SOMETHING})`;
const NOT_A_FIGURE = new RegExp(`(?<![\\w.,#$-])(?:${DATE}|${HTTP_STATUS})`, "g");

const PATTERNS: Record<Exclude<RuleName, "long-block">, RegExp> = {
  ticket: /(?<!&)#\d+\b/g,
  history: /\b(?:used to|previously|is now|was renamed|moved from)\b/gi,
  // A digit after a letter, `ADR-` or `U+` is part of a name, and after `#` it is a ticket.
  figure: /(?<![\w.#]|[A-Za-z]-|U\+)(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+|\d{2,})/g,
  count: new RegExp(
    `\\b(?:${NUMBER_WORDS})\\s+(?:(?!(?:${NOT_COUNTED})\\b)[\\w-]+\\s+)?(?!(?:${NOT_COUNTED})\\b)[a-z]+(?<!s)s\\b`,
    "gi",
  ),
  deliberate: /\bdeliberate(?:ly)?\b/gi,
};

export function commentFindings(path: string, text: string, added: ReadonlySet<number>): Finding[] {
  return commentBlocks(path, text)
    .flatMap((block) => [...lengthFindings(path, block, added), ...patternFindings(path, block, added)])
    .sort((a, b) => a.line - b.line);
}

function lengthFindings(path: string, block: Block, added: ReadonlySet<number>): Finding[] {
  const lines = block.map(({ line }) => line).filter((line) => added.has(line));
  if (lines.length <= LONGEST_BLOCK) return [];
  return [{ path, line: lines[0]!, rule: "long-block", matches: [`${lines.length} lines`] }];
}

function patternFindings(path: string, block: Block, added: ReadonlySet<number>): Finding[] {
  // Matched on the whole block, because a phrase can wrap from one line to the next.
  const prose = block.map((line) => line.words).join(" ");
  const findings: Finding[] = [];
  for (const [rule, pattern] of Object.entries(PATTERNS) as [keyof typeof PATTERNS, RegExp][]) {
    const byLine = new Map<number, string[]>();
    const searched = rule === "figure" ? prose.replace(NOT_A_FIGURE, (skipped) => " ".repeat(skipped.length)) : prose;
    for (const match of searched.matchAll(pattern)) {
      const line = linesOf(block, match.index, match[0].length).find((each) => added.has(each));
      if (line !== undefined) byLine.set(line, [...(byLine.get(line) ?? []), match[0]]);
    }
    for (const [line, matches] of byLine) findings.push({ path, line, rule, matches });
  }
  return findings;
}

function linesOf(block: Block, start: number, length: number): number[] {
  const lines: number[] = [];
  let from = 0;
  for (const { line, words } of block) {
    if (from < start + length && from + words.length > start) lines.push(line);
    from += words.length + 1;
  }
  return lines;
}

function commentBlocks(path: string, text: string): Block[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  const lineOf = (position: number) => source.getLineAndCharacterOfPosition(position).line + 1;
  const blocks: Block[] = [];
  let lastLine = 0;
  let canGrow = false;
  for (const { start, end } of comments(source)) {
    const first = lineOf(start);
    const lines = text.slice(start, end).split("\n").map((raw, i) => ({ line: first + i, words: withoutMarkers(raw) }));
    const ownLine = text.slice(text.lastIndexOf("\n", start - 1) + 1, start).trim() === "";
    if (canGrow && ownLine && first === lastLine + 1) blocks.at(-1)!.push(...lines);
    else blocks.push(lines);
    lastLine = lineOf(end);
    canGrow = ownLine;
  }
  return blocks;
}

function withoutMarkers(raw: string): string {
  return raw.replace(/\*\/\s*$/, "").replace(/^\s*(?:\/\/+|\/?\*+)?/, "").trim();
}

/**
 * Only the parser knows a regex, a template or JSX text from code, so it splits the
 * file into tokens and the scanner reads just the gaps between them.
 */
function comments(source: TypeScript.SourceFile): { start: number; end: number }[] {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false);
  const found: { start: number; end: number }[] = [];
  const readGap = (start: number, end: number) => {
    scanner.setText(source.text, start, end - start);
    for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
      if (kind === ts.SyntaxKind.SingleLineCommentTrivia || kind === ts.SyntaxKind.MultiLineCommentTrivia) {
        found.push({ start: scanner.getTokenStart(), end: scanner.getTokenEnd() });
      }
    }
  };
  const visit = (node: TypeScript.Node) => {
    if (node.kind === ts.SyntaxKind.JsxText) return;
    const children = node.getChildren(source).filter((child) => !ts.isJSDoc(child));
    if (children.length > 0) children.forEach(visit);
    else if (node.getStart(source) > node.pos) readGap(node.pos, node.getStart(source));
  };
  visit(source);
  return found;
}
