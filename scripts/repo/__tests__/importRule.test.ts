import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { posix, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../../shared/repoRoot.ts";

const OPTIONS: ts.CompilerOptions = { moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true };
const isCode = (path: string) => /\.[cm]?[jt]sx?$/.test(path);

/** What a file names in an import, a re-export, an `import()` or an `import("...")` type, types included. */
function specifiersIn(path: string, text: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const named =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
      : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) ? node.argument.literal
      : ts.isExternalModuleReference(node) ? node.expression
      : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0]
      : undefined;
    if (named !== undefined && ts.isStringLiteralLike(named)) found.push(named.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest));
  return found;
}

/** The repo path a relative import reaches, or a package's or `node:` module's own name. */
function reached(from: string, specifier: string): string {
  if (!specifier.startsWith(".")) return specifier;
  const found = ts.resolveModuleName(specifier, resolve(repoRoot, from), OPTIONS, ts.sys).resolvedModule;
  return found === undefined ? posix.join(posix.dirname(from), specifier) : relative(repoRoot, found.resolvedFileName).replaceAll("\\", "/");
}

const known = new Map<string, string[]>();
function importsOf(path: string): string[] {
  const imports = known.get(path) ?? specifiersIn(path, readFileSync(resolve(repoRoot, path), "utf8")).map((s) => reached(path, s));
  known.set(path, imports);
  return imports;
}

function codeIn(folder: string): string[] {
  return execFileSync("git", ["ls-files", "-co", "--exclude-standard", "--", folder], { cwd: repoRoot, encoding: "utf8" })
    .split("\n")
    .filter((path) => isCode(path) && existsSync(resolve(repoRoot, path)));
}

/** Each import from `folder` that `allowed` refuses, as "file > what it reaches". */
function refused(folder: string, allowed: (path: string) => boolean): string[] {
  return codeIn(folder).flatMap((file) => importsOf(file).filter((path) => !allowed(path)).map((path) => `${file} > ${path}`));
}

/** The shortest way from any of `files` to each Node module they reach through the repo's own code. */
function waysToNode(files: readonly string[]): string[] {
  const ways = new Map(files.map((file) => [file, file]));
  const found: string[] = [];
  for (const [file, way] of ways) {
    for (const path of importsOf(file)) {
      if (isBuiltin(path)) found.push(`${way} > ${path}`);
      else if (!ways.has(path) && isCode(path) && existsSync(resolve(repoRoot, path))) ways.set(path, `${way} > ${path}`);
    }
  }
  return found;
}

describe("the import rule", () => {
  it("scripts/ never imports web/", () => {
    expect(refused("scripts", (path) => !path.startsWith("web/"))).toEqual([]);
  });

  it("web/ imports only shared/ and editor/ from scripts/", () => {
    expect(refused("web", (path) => !path.startsWith("scripts/") || /^scripts\/(shared|editor)\//.test(path))).toEqual([]);
  });

  it("the browser's editor code reaches no Node module, through types or not", () => {
    const editor = codeIn("web/src/editor").filter((path) => !path.includes("/__tests__/"));
    expect(editor).toContain("web/src/editor/main.tsx");
    expect(waysToNode(editor)).toEqual([]);
  });

  it("reads every form an import takes", () => {
    const text = `
      import "a"; import { b } from "b"; import type { C } from "c"; import { type D } from "d"; import e = require("e");
      export * from "f"; export { g } from "g"; export type { H } from "h";
      const i = () => import("i"); type J = typeof import("j"); type K = import("k").K;
      const no = "l"; // import "m";
    `;
    expect(specifiersIn("x.ts", text).join("")).toBe("abcdefghijk");
  });
});
