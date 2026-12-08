// SEC-40 (BP-14): the extension never reads or sends anything from LinkedIn pages. An AST scan of
// every extension script finds no DOM reads (querySelector*, getElement*, innerText, textContent or
// value reads, document.body, selection or page text) and no network calls; the only page access
// is a write to `document.activeElement` (and execCommand('insertText') on it).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { ROOT } from "../support/helpers";

const EXT = path.join(ROOT, "extension");
const READ_CALLS = new Set(["querySelector", "querySelectorAll", "getElementById", "getElementsByClassName", "getElementsByTagName", "getElementsByName", "closest", "getSelection", "getAttribute", "fetch", "sendBeacon"]);
const READ_PROPS = new Set(["innerText", "textContent", "value", "body", "cookie", "title", "outerText", "children", "childNodes", "parentElement", "forms", "links", "images"]);

function isWriteTarget(node: ts.Node): boolean {
  const p = node.parent;
  return !!p && ts.isBinaryExpression(p) && p.left === node && p.operatorToken.kind === ts.SyntaxKind.EqualsToken;
}

function domReads(code: string, file = "x.js"): string[] {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const hits: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n)) {
      const callee = n.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : "";
      if (READ_CALLS.has(name)) hits.push(`${name}()`);
      if (name === "XMLHttpRequest" || name === "WebSocket") hits.push(name);
    }
    if (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && ["XMLHttpRequest", "WebSocket", "MutationObserver", "EventSource"].includes(n.expression.text)) {
      hits.push(`new ${n.expression.text}`);
    }
    if (ts.isPropertyAccessExpression(n) && READ_PROPS.has(n.name.text) && !isWriteTarget(n)) hits.push(`.${n.name.text} read`);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

describe("SEC-40 the extension reads nothing from LinkedIn", () => {
  it("the scan catches planted reads and allows activeElement writes", () => {
    expect(domReads("document.querySelector('.msg-form').focus()")).not.toEqual([]);
    expect(domReads("const t = document.activeElement.innerText;")).not.toEqual([]);
    expect(domReads("fetch('https://www.linkedin.com/voyager/api/me')")).not.toEqual([]);
    expect(domReads("new MutationObserver(() => {})")).not.toEqual([]);
    expect(domReads("const el = document.activeElement; if (el && el.isContentEditable) document.execCommand('insertText', false, t);")).toEqual([]);
  });

  it("every extension script is clean", () => {
    expect(existsSync(EXT)).toBe(true);
    const files = readdirSync(EXT).filter((f) => /\.m?js$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      expect({ f, reads: domReads(readFileSync(path.join(EXT, f), "utf8"), f) }).toEqual({ f, reads: [] });
    }
  });
});
